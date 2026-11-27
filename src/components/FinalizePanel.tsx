"use client";

import { useEffect, useState } from "react";
import type { ContractCase } from "@/lib/case-types";

type Props = {
  contractCase: ContractCase;
  onCaseChange: (c: ContractCase) => void;
};

type PreviewInfo = { pages: number; contentHash: string; signed: boolean };

const fmt = (iso: string) => new Date(iso).toLocaleString("zh-TW", { hour12: false });
/**
 * ③ 定稿頁，版面跟 ② 一樣：
 * 左邊選版本和定稿按鈕、中間是 PDF 預覽（浮水印、頁碼、指紋都在上面）、右邊是保護資訊。
 */
export default function FinalizePanel({ contractCase, onCaseChange }: Props) {
  // 我方、對方的版本都能定稿（雙方同意對方的版本也很常見）；只要有排版用的內容。
  const mine = contractCase.versions.filter((v) => !!v.markdown);
  const final = contractCase.final;

  const [versionId, setVersionId] = useState("");
  const selected = mine.find((v) => v.id === versionId) ?? mine.find((v) => v.id === final?.versionId) ?? mine.at(-1);
  const isFinal = !!final && final.versionId === selected?.id;

  const [loaded, setLoaded] = useState<{ key: string; info: PreviewInfo | null; error: string } | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 換版本或重新定稿時 previewKey 會變，重抓預覽資訊。
  const previewKey = `${selected?.id}:${final?.fileHash ?? ""}`;
  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    fetch(`/api/cases/${contractCase.id}/preview?version=${selectedId}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(await res.text());
        return (await res.json()) as PreviewInfo;
      })
      .then((info) => !cancelled && setLoaded({ key: previewKey, info, error: "" }))
      .catch((e) => !cancelled && setLoaded({ key: previewKey, info: null, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      cancelled = true;
    };
  }, [contractCase.id, selectedId, previewKey]);

  const current = loaded?.key === previewKey ? loaded : null;
  const info = current?.info ?? null;
  const loadingPreview = !current;

  async function finalize() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/cases/${contractCase.id}/finalize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId: selected.id }),
      });
      if (!res.ok) throw new Error(await res.text());
      onCaseChange((await res.json()) as ContractCase);
      setConfirming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (mine.length === 0 || !selected) {
    return (
      <div className="compare-empty">
        <h2>還沒有可定稿的版本</h2>
        <p>先到「① 起草與協作」，把合約存成版本，才能定稿。</p>
      </div>
    );
  }

  const pageUrl = (n: number) =>
    `/api/cases/${contractCase.id}/preview?version=${selected.id}&page=${n}&k=${encodeURIComponent(previewKey)}`;

  return (
    <div className="compare">
      <aside className="versions">
        <h2>{contractCase.title}</h2>
        <p className="hint">選一個版本（我方或對方），先看定稿後的樣子，雙方都同意了再定稿。</p>
        <ol className="version-list">
          {mine.map((v) => (
            <li key={v.id} className={`${v.source === "mine" ? "mine" : "counterparty"} pickable${v.id === selected.id ? " picked" : ""}`}>
              <button
                className="pick"
                onClick={() => {
                  setVersionId(v.id);
                  setConfirming(false);
                  setError("");
                }}
              >
                <span className="badge">{final?.versionId === v.id ? "已定稿" : v.source === "mine" ? "我方" : "對方"}</span>
                <span className="v-num">v{v.number}</span>
                <span className="v-note">{v.note}</span>
                <span className="v-meta">{fmt(v.createdAt)}</span>
              </button>
            </li>
          ))}
        </ol>

        <div className="finalize-actions">
          {isFinal ? (
            <>
              <p className="final-title">✓ v{selected.number} 已定稿</p>
              <a className="primary-link" href={`/api/cases/${contractCase.id}/final`} download>下載最終版 PDF</a>
            </>
          ) : !confirming ? (
            <button className="primary" onClick={() => setConfirming(true)} disabled={busy || !info}>
              定稿 v{selected.number}
            </button>
          ) : (
            <div className="confirm">
              <p>
                確定把 v{selected.number} 定稿？會加上數位簽章。
                {final ? `目前的最終版 v${final.versionNumber} 會被取代。` : ""}
              </p>
              <div className="confirm-actions">
                <button className="primary" onClick={finalize} disabled={busy}>
                  {busy ? "定稿中…" : "確定定稿"}
                </button>
                <button className="secondary" onClick={() => setConfirming(false)} disabled={busy}>取消</button>
              </div>
            </div>
          )}
          {error && <p className="error">{error}</p>}
        </div>
      </aside>

      <main className="diff-main">
        <div className="pickers">
          <span>
            {isFinal ? "最終版" : "定稿預覽"}：v{selected.number}・{selected.note}
            {info ? `（共 ${info.pages} 頁）` : ""}
          </span>
          <span className={`state-pill${isFinal ? " done" : ""}`}>{isFinal ? "已簽章" : "尚未簽章"}</span>
        </div>
        <div className="pdf-pages">
          {loadingPreview && <p className="hint">產生預覽中…</p>}
          {current?.error && <p className="error">預覽失敗：{current.error}</p>}
          {info &&
            Array.from({ length: info.pages }, (_, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={pageUrl(i + 1)} alt={`第 ${i + 1} 頁`} loading="lazy" />
            ))}
        </div>
      </main>

      <aside className="summary">
        <p className="count">保護資訊</p>
        <dl className="protect">
          <dt>內容指紋（SHA-256）</dt>
          <dd className="hash">{info?.contentHash.toUpperCase() ?? "…"}</dd>
          <dt>浮水印</dt>
          <dd>每頁斜放「Aequitas 最終版」，加案件編號 {contractCase.id.slice(0, 8).toUpperCase()} 和內容指紋前 8 碼</dd>
          <dt>頁尾</dt>
          <dd>每頁標示頁碼、最終版、案件編號、內容指紋前 16 碼</dd>
          <dt>數位簽章</dt>
          <dd>{isFinal ? "已簽章（Aequitas Demo Signer）" : "按下定稿時加上（Aequitas Demo Signer）"}</dd>
          {isFinal && final && (
            <>
              <dt>定稿時間</dt>
              <dd>{fmt(final.createdAt)}</dd>
              <dt>檔案指紋（SHA-256）</dt>
              <dd className="hash">{final.fileHash.toUpperCase()}</dd>
            </>
          )}
        </dl>
      </aside>
    </div>
  );
}
