import "server-only";
import { createHash } from "node:crypto";
import DiffMatchPatch from "diff-match-patch";
import forge from "node-forge";
import type { FinalRecord, VerifyChange, VerifyCheck, Verdict } from "./case-types";
import { getSigningCertPem } from "./signing-cert";
import { clauseAt, normalizePlain } from "./text";

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/**
 * 抽出 PDF 的內文，拿掉我們自己加的浮水印和頁尾，只留合約本文。
 * 浮水印和頁尾裡有案件編號和指紋，冒充檔會不一樣，但那由指紋和簽章檢查負責；
 * 這裡只比合約內容，修改清單才不會被浮水印淹沒。
 */
export async function pdfText(pdf: Uint8Array) {
  const { extractText } = await import("unpdf");
  const { text } = await extractText(pdf.slice(), { mergePages: true });
  return normalizePlain(
    text
      .replace(/第\s*\d+\s*\/\s*\d+\s*頁\s*最終版\s*案件\s*[0-9A-F]{8}\s*內容指紋\s*SHA-256：\s*[0-9A-F]{16}…/g, "")
      .replace(/Aequitas\s*最終版/g, "")
      .replace(/案件\s*[0-9A-F]{8}\s*・\s*內容指紋\s*[0-9A-F]{8}/g, ""),
  );
}

/** 找出 PDF 裡所有簽章的涵蓋範圍（/ByteRange [a b c d]）。 */
function byteRanges(pdf: Buffer) {
  const text = pdf.toString("latin1");
  return [...text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)].map((m) =>
    m.slice(1, 5).map(Number) as [number, number, number, number],
  );
}

/** 驗證我們的簽章：涵蓋原版整份、內容摘要正確、簽章正確、而且是我們的憑證。 */
async function checkOurSignature(pdf: Buffer, originalSize: number): Promise<{ ok: boolean; detail: string }> {
  const range = byteRanges(pdf).find(([a, , c, d]) => a === 0 && c + d === originalSize);
  if (!range) return { ok: false, detail: "找不到 Aequitas 定稿時加上的簽章。" };
  const [a, b, c, d] = range;
  if (pdf.length < c + d) return { ok: false, detail: "檔案比原版短，簽章範圍不完整。" };

  try {
    const hex = pdf.toString("latin1", a + b + 1, c - 1).replace(/0+$/, "");
    const signed = Buffer.concat([pdf.subarray(a, a + b), pdf.subarray(c, c + d)]);
    const p7 = forge.pkcs7.messageFromAsn1(
      forge.asn1.fromDer(forge.util.hexToBytes(hex.length % 2 ? `${hex}0` : hex)),
    ) as forge.pkcs7.PkcsSignedData & { rawCapture: { authenticatedAttributes: forge.asn1.Asn1[]; signature: string } };
    const attrs = p7.rawCapture.authenticatedAttributes;
    const digestAttr = attrs.find(
      (attr) => forge.asn1.derToOid((attr.value as forge.asn1.Asn1[])[0].value as string) === forge.pki.oids.messageDigest,
    );
    const embedded = (((digestAttr?.value as forge.asn1.Asn1[])[1].value as forge.asn1.Asn1[])[0].value as string) ?? "";
    if (Buffer.from(embedded, "binary").toString("hex") !== createHash("sha256").update(signed).digest("hex")) {
      return { ok: false, detail: "簽章記錄的內容摘要和檔案對不上，原版內容被動過。" };
    }

    const set = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SET, true, attrs);
    const attrDigest = forge.md.sha256.create().update(forge.asn1.toDer(set).getBytes());
    const cert = p7.certificates[0];
    const publicKey = cert.publicKey as forge.pki.rsa.PublicKey;
    if (!publicKey.verify(attrDigest.digest().bytes(), p7.rawCapture.signature)) {
      return { ok: false, detail: "簽章本身驗證失敗，簽章被破壞。" };
    }
    const ours = forge.pki.certificateFromPem(await getSigningCertPem());
    if (forge.pki.certificateToPem(cert) !== forge.pki.certificateToPem(ours)) {
      return { ok: false, detail: "簽章不是 Aequitas 的憑證簽的。" };
    }
    return { ok: true, detail: "Aequitas 的數位簽章完整有效，原版內容沒有被動過。" };
  } catch {
    return { ok: false, detail: "讀不到簽章內容，簽章可能被破壞。" };
  }
}

/** 逐字比對最終版和回傳檔的文字。 */
function diffText(finalText: string, returnedText: string): VerifyChange[] {
  const dmp = new DiffMatchPatch();
  const diffs = dmp.diff_main(finalText, returnedText);
  dmp.diff_cleanupSemantic(diffs);
  const changes: VerifyChange[] = [];
  let pos = 0;
  let current: VerifyChange | null = null;
  const CONTEXT = 16;
  for (const [op, text] of diffs) {
    if (op === 0) {
      if (current) current.after = text.slice(0, CONTEXT).split("\n")[0];
      current = null;
      pos += text.length;
      continue;
    }
    if (!current) {
      const before = finalText.slice(Math.max(0, pos - CONTEXT), pos).split("\n").at(-1) ?? "";
      current = { clause: clauseAt(finalText, pos), removed: "", added: "", before };
      changes.push(current);
    }
    if (op === -1) {
      current.removed += text;
      pos += text.length;
    } else {
      current.added += text;
    }
  }
  return changes;
}

export type VerifyOutcome = {
  verdict: Verdict;
  summary: string;
  checks: VerifyCheck[];
  changes: VerifyChange[];
  fileHash: string;
  fileSize: number;
};

/**
 * ④ 回簽驗證，分三層：
 * 1. 整份檔案指紋一樣 → 完全沒動。
 * 2. 檔案開頭（原版那段）指紋一樣 + 我們的簽章有效 → 原版完整，對方只在後面追加（例如簽名）。
 * 3. 抽出文字逐字比對 → 防止有人用後加的內容蓋掉原文，也能處理被重新存檔的檔案。
 */
export async function verifyReturnedPdf(final: FinalRecord, finalPdf: Buffer, returned: Buffer): Promise<VerifyOutcome> {
  const fileHash = sha256(returned);
  const base = { fileHash, fileSize: returned.length };
  const checks: VerifyCheck[] = [];

  // 第 1 層
  const identical = fileHash === final.fileHash;
  checks.push({
    key: "whole",
    label: "整份檔案指紋",
    status: identical ? "pass" : "info",
    detail: identical ? "和最終版一模一樣，連一個位元組都沒變。" : "和最終版不同（對方簽名也會讓整份指紋改變，請看下面幾項）。",
  });
  if (identical) {
    return {
      ...base,
      verdict: "identical",
      summary: "這份檔案就是最終版本身，沒有任何修改，也還沒有對方的簽名。",
      checks: [
        ...checks,
        { key: "prefix", label: "原版段落指紋", status: "pass", detail: "同上。" },
        { key: "signature", label: "Aequitas 數位簽章", status: "pass", detail: "同上。" },
        { key: "text", label: "內文逐字比對", status: "pass", detail: "同上。" },
      ],
      changes: [],
    };
  }

  // 第 2 層
  const prefixOk =
    returned.length > final.fileSize && sha256(returned.subarray(0, final.fileSize)) === final.fileHash;
  checks.push({
    key: "prefix",
    label: "原版段落指紋",
    status: prefixOk ? "pass" : "fail",
    detail: prefixOk
      ? `檔案前 ${final.fileSize.toLocaleString()} 位元組和最終版完全相同，對方只在後面追加了 ${(returned.length - final.fileSize).toLocaleString()} 位元組。`
      : "檔案開頭和最終版不同：原版被改寫，或被重新存檔、列印成新的 PDF。",
  });

  const sig = await checkOurSignature(returned, final.fileSize);
  checks.push({ key: "signature", label: "Aequitas 數位簽章", status: sig.ok ? "pass" : "fail", detail: sig.detail });

  // 第 3 層
  let changes: VerifyChange[] = [];
  let textStatus: VerifyCheck["status"] = "pass";
  let textDetail = "顯示出來的內文和最終版一字不差。";
  try {
    changes = diffText(await pdfText(finalPdf), await pdfText(returned));
    const removed = changes.some((c) => c.removed.trim());
    if (changes.length === 0) {
      textStatus = "pass";
    } else if (!removed) {
      textStatus = "warn";
      textDetail = `原文沒有被刪改，但多了 ${changes.length} 處文字。可能是對方的簽名或日期，請看下方清單確認。`;
    } else {
      textStatus = "fail";
      textDetail = `內文有 ${changes.length} 處和最終版不同。`;
    }
  } catch {
    textStatus = "fail";
    textDetail = "讀不到檔案裡的文字（可能是掃描檔），無法逐字比對。";
  }
  checks.push({ key: "text", label: "內文逐字比對", status: textStatus, detail: textDetail });

  // 結論
  let verdict: Verdict;
  let summary: string;
  if (textStatus === "fail" && changes.some((c) => c.removed.trim())) {
    verdict = "modified";
    summary = "內文被修改過，這份不是雙方定稿的版本。請看下方被改的地方。";
  } else if (textStatus === "fail") {
    verdict = "review";
    summary = "無法比對內文（可能是掃描檔），請人工核對。";
  } else if (prefixOk && sig.ok && textStatus === "pass") {
    verdict = "passed";
    summary = "原版完整、簽章有效、內文一字不差。對方只在檔案後面追加內容（例如數位簽名）。";
  } else if (prefixOk && sig.ok) {
    verdict = "review";
    summary = "原版完整、簽章有效，但畫面上多了一些文字。請確認那些只是對方的簽名或日期。";
  } else {
    verdict = "review";
    summary =
      textStatus === "pass"
        ? "內文一字不差，但檔案被重新存檔過，Aequitas 的數位簽章已經失效。內容沒問題，但無法用簽章證明。"
        : "檔案被重新存檔過，簽章已失效，而且多了一些文字。請人工核對。";
  }

  return { ...base, verdict, summary, checks, changes };
}
