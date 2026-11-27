import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { buildSignedFinalPdf } from "./pdf-final";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CaseSummary, CaseVersion, ContractCase, PairAnalysis, Verification, VersionSource } from "./case-types";

/**
 * demo 用的檔案儲存：每個案件一個 JSON 檔，放在專案的 data/cases/。
 * 之後要上線再換成資料庫。
 */
const DIR = path.join(process.cwd(), "data", "cases");
const FINAL_DIR = path.join(process.cwd(), "data", "finals");

export const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

const isValidId = (id: string) => /^[a-f0-9-]{36}$/.test(id);

async function save(c: ContractCase) {
  await mkdir(DIR, { recursive: true });
  await writeFile(path.join(DIR, `${c.id}.json`), JSON.stringify(c, null, 2), "utf8");
}

export async function getCase(id: string): Promise<ContractCase | null> {
  if (!isValidId(id)) return null;
  try {
    return JSON.parse(await readFile(path.join(DIR, `${id}.json`), "utf8")) as ContractCase;
  } catch {
    return null;
  }
}

export async function listCases(): Promise<CaseSummary[]> {
  let files: string[] = [];
  try {
    files = (await readdir(DIR)).filter((f) => f.endsWith(".json"));
  } catch {
    return [];
  }
  const cases = await Promise.all(files.map((f) => getCase(f.replace(/\.json$/, ""))));
  return cases
    .filter((c): c is ContractCase => c !== null)
    .map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt, versionCount: c.versions.length }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createCase(title: string): Promise<ContractCase> {
  const now = new Date().toISOString();
  const c: ContractCase = { id: randomUUID(), title, createdAt: now, updatedAt: now, versions: [] };
  await save(c);
  return c;
}

/**
 * ③ 定稿：把我方某一版做成簽好章的 PDF，存下兩種指紋。
 * 同一案件再定稿一次，會換成新的最終版。
 */
export async function finalizeCase(id: string, versionId: string) {
  const c = await getCase(id);
  if (!c) return { error: "找不到這個案件。", status: 404 } as const;
  const version = c.versions.find((v) => v.id === versionId);
  if (!version?.markdown || version.source !== "mine") return { error: "只能把我方的版本定稿。", status: 400 } as const;

  const contentHash = sha256(version.plain);
  const pdf = await buildSignedFinalPdf({ markdown: version.markdown, title: c.title, caseId: c.id, contentHash });
  await mkdir(FINAL_DIR, { recursive: true });
  await writeFile(path.join(FINAL_DIR, `${c.id}.pdf`), pdf);

  const now = new Date().toISOString();
  c.final = {
    versionId: version.id,
    versionNumber: version.number,
    createdAt: now,
    contentHash,
    fileHash: sha256(pdf),
    fileSize: pdf.length,
    fileName: `${c.title}_最終版_v${version.number}.pdf`,
  };
  c.updatedAt = now;
  await save(c);
  return { contractCase: c } as const;
}

export const analysisKey = (baseId: string, targetId: string) => `${baseId}>${targetId}`;

/** ② AI 法律分析存進案件，同一對版本再分析會覆蓋。 */
export async function saveAnalysis(id: string, analysis: PairAnalysis) {
  const c = await getCase(id);
  if (!c) return null;
  c.analyses = { ...(c.analyses ?? {}), [analysisKey(analysis.baseId, analysis.targetId)]: analysis };
  c.updatedAt = new Date().toISOString();
  await save(c);
  return c;
}

/** ④ 回簽驗證：拿回傳的 PDF 跟最終版比，結果存進案件紀錄。 */
export async function verifyReturned(id: string, fileName: string, returned: Buffer) {
  const c = await getCase(id);
  if (!c) return { error: "找不到這個案件。", status: 404 } as const;
  const finalPdf = await readFinalPdf(id);
  if (!c.final || !finalPdf) return { error: "這個案件還沒有定稿，無法驗證。", status: 400 } as const;

  const { verifyReturnedPdf } = await import("./pdf-verify");
  const outcome = await verifyReturnedPdf(c.final, finalPdf, returned);
  const now = new Date().toISOString();
  const record: Verification = {
    id: randomUUID(),
    createdAt: now,
    fileName,
    finalVersionNumber: c.final.versionNumber,
    finalFileHash: c.final.fileHash,
    ...outcome,
  };
  c.verifications = [...(c.verifications ?? []), record];
  c.updatedAt = now;
  await save(c);
  return { contractCase: c, verification: record } as const;
}

export async function readFinalPdf(id: string): Promise<Buffer | null> {
  if (!isValidId(id)) return null;
  try {
    return await readFile(path.join(FINAL_DIR, `${id}.pdf`));
  } catch {
    return null;
  }
}

export async function addVersion(
  id: string,
  input: { source: VersionSource; note: string; plain: string; markdown?: string; fileName?: string },
): Promise<{ contractCase: ContractCase; version: CaseVersion } | null> {
  const c = await getCase(id);
  if (!c) return null;
  const now = new Date().toISOString();
  const version: CaseVersion = {
    id: randomUUID(),
    number: c.versions.length + 1,
    createdAt: now,
    ...input,
  };
  c.versions.push(version);
  c.updatedAt = now;
  await save(c);
  return { contractCase: c, version };
}
