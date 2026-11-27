"use client";

import { useState } from "react";
import type { ContractCase, Verdict, Verification, VerifyCheck } from "@/lib/case-types";

type Props = {
  contractCase: ContractCase;
  onCaseChange: (c: ContractCase) => void;
};

const fmt = (iso: string) => new Date(iso).toLocaleString("zh-TW", { hour12: false });

const VERDICT: Record<Verdict, { label: string; tone: string }> = {
  identical: { label: "完全一致", tone: "ok" },
  passed: { label: "驗證通過", tone: "ok" },
  review: { label: "需要人工確認", tone: "warn" },
  modified: { label: "內容被修改", tone: "bad" },
};

const CHECK_ICON: Record<VerifyCheck["status"], string> = { pass: "✓", warn: "!", fail: "✕", info: "i" };

const short = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}…` : text);

/** ④ 回簽驗證，版面跟 ② 一樣：左邊上傳與紀錄、中間結果、右邊指紋細節。 */
export default function VerifyView({ contractCase, onCaseChange }: Props) {
  const history = contractCase.verifications ?? [];
  const final = contractCase.final;
  const [pickedId, setPickedId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const picked: Verification | undefined = history.find((v) => v.id === pickedId) ?? history.at(-1);

  async function upload(form: HTMLFormElement) {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`/api/cases/${contractCase.id}/verify`, { method: "POST", body: new FormData(form) });
      if (!res.ok) throw new Error(await res.text());
      const { contractCase: updated, verification } = (await res.json()) as {
        contractCase: ContractCase;
        verification: Verification;
      };
      onCaseChange(updated);
      setPickedId(verification.id);
      form.reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!final) {
    return (
      <div className="compare-empty">
        <h2>還沒有定稿</h2>
        <p>先到「③ 定稿」產生最終版 PDF，寄給對方簽名。對方回簽後，再回到這裡上傳驗證。</p>
      </div>
    );
  }

  return (
    <div className="compare">
      <aside className="versions">
        <h2>{contractCase.title}</h2>
        <p className="hint">對照的最終版：v{final.versionNumber}（{fmt(final.createdAt)} 定稿）</p>

        <form
          className="upload"
          onSubmit={(e) => {
            e.preventDefault();
            upload(e.currentTarget);
          }}
        >
          <label htmlFor="verify-file">上傳對方回簽的 PDF</label>
          <input id="verify-file" name="file" type="file" accept=".pdf,application/pdf" required />
          <button className="primary" type="submit" disabled={busy}>
            {busy ? "驗證中…" : "上傳並驗證"}
          </button>
          {error && <p className="error">{error}</p>}
        </form>

        <ol className="version-list">
          {[...history].reverse().map((v) => (
            <li key={v.id} className={`pickable${v.id === picked?.id ? " picked" : ""}`}>
              <button className="pick" onClick={() => setPickedId(v.id)}>
                <span className={`badge verdict-${VERDICT[v.verdict].tone}`}>{VERDICT[v.verdict].label}</span>
                <span className="v-note">{v.fileName}</span>
                <span className="v-meta">{fmt(v.createdAt)}</span>
              </button>
            </li>
          ))}
          {history.length === 0 && <li className="hint">還沒有驗證紀錄。</li>}
        </ol>
      </aside>

      <main className="diff-main">
        <div className="pickers">
          <span>{picked ? `驗證結果：${picked.fileName}` : "回簽驗證"}</span>
        </div>
        <div className="verify-body">
          {!picked && <p className="hint">上傳對方回簽的 PDF，系統會檢查原版有沒有被動過、簽章有沒有被破壞。</p>}
          {picked && (
            <>
              <div className={`verdict-card verdict-${VERDICT[picked.verdict].tone}`}>
                <p className="verdict-label">{VERDICT[picked.verdict].label}</p>
                <p>{picked.summary}</p>
              </div>

              <ol className="checks">
                {picked.checks.map((c) => (
                  <li key={c.key} className={`check-${c.status}`}>
                    <span className="check-icon" aria-hidden="true">{CHECK_ICON[c.status]}</span>
                    <span className="check-label">{c.label}</span>
                    <span className="check-detail">{c.detail}</span>
                  </li>
                ))}
              </ol>

              {picked.changes.length > 0 && (
                <section className="verify-changes">
                  <h3>和最終版不同的地方（{picked.changes.length} 處）</h3>
                  <ol>
                    {picked.changes.map((c, i) => (
                      <li key={i}>
                        <span className="clause">第 {i + 1} 處・{c.clause}</span>
                        <span className="row original">
                          <span className="row-label">最終版</span>
                          <span>
                            {c.before && <span className="ctx">…{c.before}</span>}
                            {c.removed ? <del>{short(c.removed)}</del> : <em>（無）</em>}
                            {c.after && <span className="ctx">{c.after}…</span>}
                          </span>
                        </span>
                        <span className="row edited">
                          <span className="row-label">回簽檔</span>
                          <span>
                            {c.before && <span className="ctx">…{c.before}</span>}
                            {c.added ? <ins>{short(c.added)}</ins> : <em>（已刪除）</em>}
                            {c.after && <span className="ctx">{c.after}…</span>}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      <aside className="summary">
        <p className="count">指紋對照</p>
        <dl className="protect">
          <dt>最終版檔案指紋</dt>
          <dd className="hash">{final.fileHash.toUpperCase()}</dd>
          <dt>最終版大小</dt>
          <dd>{final.fileSize.toLocaleString()} 位元組</dd>
          {picked && (
            <>
              <dt>回簽檔指紋</dt>
              <dd className="hash">{picked.fileHash.toUpperCase()}</dd>
              <dt>回簽檔大小</dt>
              <dd>{picked.fileSize.toLocaleString()} 位元組</dd>
              {picked.finalFileHash !== final.fileHash && (
                <dd className="error">這筆紀錄是對照舊的最終版 v{picked.finalVersionNumber}，之後有重新定稿。</dd>
              )}
            </>
          )}
        </dl>
      </aside>
    </div>
  );
}
