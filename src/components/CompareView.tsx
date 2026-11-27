"use client";

import { useEffect, useMemo, useState } from "react";
import type { CaseVersion, ChangeAnalysis, ContractCase, PairAnalysis } from "@/lib/case-types";
import { blocksOf, compareBlocks } from "@/lib/compare";
import { DEGREE_LABEL, mostBalanced, verdictFor } from "@/lib/verdict";
import { docxUrl } from "./CasePanel";
import FormalDoc from "./FormalDoc";
import LawRefChip from "./LawRefChip";

type Props = {
  contractCase: ContractCase | null;
  onCaseChange: (c: ContractCase) => void;
};

const RISK: Record<ChangeAnalysis["risk"], string> = { low: "風險低", medium: "風險中", high: "風險高" };
const DEGREE = { slight: "些微", clear: "明顯", strong: "強烈" } as const;
const FAVORED = { partyA: "甲方有利", partyB: "乙方有利", balanced: "雙方平衡" } as const;
const ACTION = { accept: "可接受", compromise: "建議折衷", reject: "建議退回", add: "建議新增" } as const;

const label = (v: CaseVersion) =>
  `v${v.number}・${v.source === "mine" ? "我方" : "對方"}・${v.note}`;

const SNIPPET_MAX = 20;

/**
 * 原稿／修改後的顯示片段：含修改的字在內最多 20 字，剩下的省略。
 * 修改的字本身超過 20 字就只留前 20 字；還有空間時，前後文各分一半。
 */
function snippet(before: string, changed: string, after: string) {
  if (changed.length >= SNIPPET_MAX) return { before: "", mid: `${changed.slice(0, SNIPPET_MAX)}…`, after: "" };
  const room = SNIPPET_MAX - changed.length;
  const afterLen = Math.min(after.length, Math.floor(room / 2));
  const beforeLen = Math.min(before.length, room - afterLen);
  return { before: beforeLen ? before.slice(-beforeLen) : "", mid: changed, after: after.slice(0, afterLen) };
}

export default function CompareView({ contractCase, onCaseChange }: Props) {
  const versions = useMemo(() => contractCase?.versions ?? [], [contractCase]);
  const [baseId, setBaseId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  // 打開比對頁時重新讀一次案件，才看得到別的地方新增的版本。
  const caseId = contractCase?.id;
  useEffect(() => {
    if (!caseId) return;
    fetch(`/api/cases/${caseId}`)
      .then((res) => (res.ok ? (res.json() as Promise<ContractCase>) : null))
      .then((fresh) => fresh && onCaseChange(fresh))
      .catch(() => {});
  }, [caseId, onCaseChange]);

  // 預設：最新的我方版本 vs 它之後最新的一版。
  const defaultBase = [...versions].reverse().find((v) => v.source === "mine" && v !== versions.at(-1)) ?? versions.at(-2);
  const base = versions.find((v) => v.id === baseId) ?? defaultBase;
  const target = versions.find((v) => v.id === targetId) ?? versions.at(-1);

  const targetBlocks = useMemo(() => (target ? blocksOf(target) : []), [target]);
  const result = useMemo(
    () => (base && target && base.id !== target.id ? compareBlocks(blocksOf(base), targetBlocks) : null),
    [base, target, targetBlocks],
  );

  const editedLabel = target?.source === "counterparty" ? "對方修改" : "修改後";

  // ② 右欄：兩個可以收合的功能欄
  const [flashId, setFlashId] = useState("");
  const recommended = contractCase ? mostBalanced(contractCase) : null;
  const [listOpen, setListOpen] = useState(true);
  // 每一處修改各自收合，預設全部收起來，找修改處不用一直往下滑
  const [openItems, setOpenItems] = useState<Set<number>>(new Set());
  const toggleItem = (index: number) =>
    setOpenItems((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  const [adviceOpen, setAdviceOpen] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState("");

  // 這一對版本存過的 AI 分析（修改處數量對不上就當作過期）
  const saved: PairAnalysis | undefined =
    base && target ? contractCase?.analyses?.[`${base.id}>${target.id}`] : undefined;
  const analysis = saved && result && saved.changeCount === result.changes.length ? saved : undefined;
  const itemOf = (index: number) => analysis?.items.find((it) => it.index === index);

  /** 展開修改清單裡的第 n 處，並讓左邊的合約跳到那裡。 */
  function jumpToChange(n: number) {
    setListOpen(true);
    setOpenItems((prev) => new Set(prev).add(n));
    document.getElementById(`chg-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  async function analyze() {
    if (!contractCase || !base || !target) return;
    setAnalyzing(true);
    setAnalyzeError("");
    try {
      const res = await fetch(`/api/cases/${contractCase.id}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseId: base.id, targetId: target.id }),
      });
      if (!res.ok) throw new Error(await res.text());
      const { contractCase: updated } = (await res.json()) as { contractCase: ContractCase };
      onCaseChange(updated);
    } catch (e) {
      setAnalyzeError(e instanceof Error ? e.message : String(e));
    } finally {
      setAnalyzing(false);
    }
  }

  async function upload(form: HTMLFormElement) {
    if (!contractCase) return;
    setUploading(true);
    setError("");
    try {
      const res = await fetch(`/api/cases/${contractCase.id}/versions`, { method: "POST", body: new FormData(form) });
      if (!res.ok) throw new Error(await res.text());
      const { contractCase: updated } = (await res.json()) as { contractCase: ContractCase };
      onCaseChange(updated);
      setBaseId("");
      setTargetId("");
      form.reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setUploading(false);
    }
  }

  if (!contractCase) {
    return (
      <div className="compare-empty">
        <h2>還沒有選案件</h2>
        <p>先到「① 起草與協作」，在右側「案件」區塊建立或選擇一個案件，再把合約存成版本。</p>
      </div>
    );
  }

  return (
    <div className="compare">
      <aside className="versions">
        <h2>{contractCase.title}</h2>

        {/* 建議方案：雙方優勢最平衡的版本。點了才捲到那一版，版本清單的順序不變。 */}
        {recommended ? (
          <button
            className="recommend"
            onClick={() => {
              document.getElementById(`ver-${recommended.versionId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
              setFlashId(recommended.versionId);
              window.setTimeout(() => setFlashId(""), 1600);
            }}
          >
            <span className="recommend-title">建議方案・雙方優勢最平衡</span>
            <span className="recommend-version">v{recommended.number}・{recommended.note}</span>
            <span className="recommend-verdict">
              {recommended.v.text}
              {recommended.v.verdict.favored !== "balanced" && `（${DEGREE_LABEL[recommended.v.verdict.degree]}）`}
            </span>
          </button>
        ) : (
          versions.length > 1 && <p className="hint">在右側產生法律分析後，這裡會顯示雙方優勢最平衡的建議方案。</p>
        )}

        <ol className="version-list">
          {versions.map((v) => {
            const verdict = verdictFor(contractCase, v.id);
            return (
            <li key={v.id} id={`ver-${v.id}`} className={`${v.source}${flashId === v.id ? " flash" : ""}`}>
              <span className="badge">{v.source === "mine" ? "我方" : "對方"}</span>
              <span className="v-num">v{v.number}</span>
              <span className="v-note">{v.note}</span>
              <span className="v-meta">
                {new Date(v.createdAt).toLocaleString("zh-TW", { hour12: false })}
                {verdict ? (
                  <span className="v-verdict" title={verdict.detail}>{verdict.text}</span>
                ) : v.id === versions[0]?.id ? (
                  <span className="v-verdict none" title="其他版本的優勢評估都是跟這一版比較">比較基準</span>
                ) : (
                  <span className="v-verdict none" title="在右側「法律建議」產生分析（以這一版當比對版）">尚未評估</span>
                )}
                {v.fileName ? `・${v.fileName}` : ""}
              </span>
              {v.source === "mine" && v.markdown && (
                <a className="v-dl" href={docxUrl(contractCase.id, v)} download>下載 Word</a>
              )}
            </li>
            );
          })}
          {versions.length === 0 && <li className="hint">還沒有版本。</li>}
        </ol>

        <form
          className="upload"
          onSubmit={(e) => {
            e.preventDefault();
            upload(e.currentTarget);
          }}
        >
          <label htmlFor="upload-file">上傳對方回傳的版本（.docx、.md、.txt）</label>
          <input id="upload-file" name="file" type="file" accept=".docx,.md,.txt" required />
          <input id="upload-note" name="note" placeholder="備註，例如：A 公司 11/25 回傳" />
          <button className="primary" type="submit" disabled={uploading}>
            {uploading ? "上傳中…" : "上傳並比對"}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      </aside>

      <main className="diff-main">
        <div className="pickers">
          <label htmlFor="base-version">原本</label>
          <select id="base-version" value={base?.id ?? ""} onChange={(e) => setBaseId(e.target.value)}>
            {versions.map((v) => <option key={v.id} value={v.id}>{label(v)}</option>)}
          </select>
          <span aria-hidden="true">→</span>
          <label htmlFor="target-version">比對</label>
          <select id="target-version" value={target?.id ?? ""} onChange={(e) => setTargetId(e.target.value)}>
            {versions.map((v) => <option key={v.id} value={v.id}>{label(v)}</option>)}
          </select>
          <span className="legend">
            <del>原稿內容</del>
            <ins>{editedLabel}</ins>
          </span>
          {result && result.changes.length > 0 && (
            <button className="primary analyze-btn" onClick={analyze} disabled={analyzing}>
              {analyzing ? "AI 分析中…" : saved ? "重新 AI 法律建議分析" : "AI 法律建議分析"}
            </button>
          )}
        </div>

        {!result && <p className="hint">至少要有兩個不同的版本才能比對。</p>}

        {result && (
          <div className="diff-body">
            <div className="diff-text formal-wrap">
              <FormalDoc blocks={targetBlocks} redline={result.redline} />
            </div>

            <aside className="summary">
              {result.changes.length === 0 ? (
                <p className="same">✓ 兩個版本一字不差，沒有被修改。</p>
              ) : (
                <>
                  {/* 整體優勢評估：放在最上面 */}
                  {analysis && !analyzing && analysis.advice.verdict && (
                    <div className={`verdict verdict-${analysis.advice.verdict.favored}`}>
                      <span className="verdict-title">整體優勢評估</span>
                      <span className="verdict-headline">{analysis.advice.verdict.headline}</span>
                      <span className="verdict-degree">{DEGREE[analysis.advice.verdict.degree]}</span>
                    </div>
                  )}
                  {analysis && !analyzing && !analysis.advice.verdict && (
                    <p className="hint verdict-hint">這份分析是舊格式，按上方「重新 AI 法律建議分析」可以取得整體優勢評估。</p>
                  )}

                  {/* 功能欄 1：原件與修改處 */}
                  <section className="fold">
                    <button className="fold-head" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
                      <span>原件與修改處共 {result.changes.length} 處</span>
                      <span className="fold-icon" aria-hidden="true">{listOpen ? "▾" : "▸"}</span>
                    </button>
                    {listOpen && (
                      <>
                      <div className="list-tools">
                        <button onClick={() => setOpenItems(new Set(result.changes.map((c) => c.index)))}>全部展開</button>
                        <button onClick={() => setOpenItems(new Set())}>全部收合</button>
                      </div>
                      <ol className="change-list">
                        {result.changes.map((c) => {
                          const a = itemOf(c.index);
                          const open = openItems.has(c.index);
                          const oldSnip = snippet(c.before, c.removed, c.after);
                          const newSnip = snippet(c.before, c.added, c.after);
                          return (
                            <li key={c.index} className={open ? "open" : ""}>
                              <button
                                className="change-head"
                                aria-expanded={open}
                                onClick={() => {
                                  toggleItem(c.index);
                                  document.getElementById(`chg-${c.index}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                                }}
                              >
                                <span className="clause">
                                  第 {c.index + 1} 處・{c.clause}
                                  {a && <span className={`risk risk-${a.risk}`}>{RISK[a.risk]}</span>}
                                </span>
                                <span className="fold-icon" aria-hidden="true">{open ? "▾" : "▸"}</span>
                              </button>
                              {open && (
                                <>
                              <div className="change-jump">
                                <span className="row original">
                                  <span className="row-label">原稿</span>
                                  <span>
                                    {oldSnip.before && <span className="ctx">…{oldSnip.before}</span>}
                                    {c.removed ? <del>{oldSnip.mid}</del> : <em>（無）</em>}
                                    {oldSnip.after && <span className="ctx">{oldSnip.after}…</span>}
                                  </span>
                                </span>
                                <span className="row edited">
                                  <span className="row-label">{editedLabel}</span>
                                  <span>
                                    {newSnip.before && <span className="ctx">…{newSnip.before}</span>}
                                    {c.added ? <ins>{newSnip.mid}</ins> : <em>（已刪除）</em>}
                                    {newSnip.after && <span className="ctx">{newSnip.after}…</span>}
                                  </span>
                                </span>
                              </div>
                              {a && (
                                <dl className="analysis">
                                  <dt>改了什麼</dt>
                                  <dd>{a.summary}</dd>
                                  <dt>對甲方</dt>
                                  <dd>{a.forPartyA}</dd>
                                  <dt>對乙方</dt>
                                  <dd>{a.forPartyB}</dd>
                                  <dt>法律效力</dt>
                                  <dd>{a.legalEffect}</dd>
                                  <dt>規範範圍</dt>
                                  <dd>{a.scope}</dd>
                                  {a.laws.length > 0 && (
                                    <>
                                      <dt>相關法條</dt>
                                      <dd>{a.laws.join("、")}</dd>
                                    </>
                                  )}
                                </dl>
                              )}
                                </>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                      </>
                    )}
                  </section>

                  {/* 功能欄 2：法律建議 */}
                  <section className="fold">
                    <button className="fold-head" aria-expanded={adviceOpen} onClick={() => setAdviceOpen(!adviceOpen)}>
                      <span>法律建議</span>
                      <span className="fold-icon" aria-hidden="true">{adviceOpen ? "▾" : "▸"}</span>
                    </button>
                    {adviceOpen && (
                      <div className="advice">
                        {!analysis && !analyzing && (
                          <>
                            <p className="hint">
                              按上方「AI 法律建議分析」：比較 v{base?.number} 原稿和 v{target?.number} 修改後的全文，分析每一處修改對雙方的利弊、法律效力和規範範圍，並給整份文件的法律建議。
                            </p>
                          </>
                        )}
                        {analyzing && <p className="hint">AI 分析中，會先查法條，大約需要 1～2 分鐘…</p>}
                        {analyzeError && <p className="error">{analyzeError}</p>}
                        {analysis && !analyzing && (
                          <>
                            {analysis.advice.advantages && analysis.advice.advantages.length > 0 && (
                              <>
                                <h4>取得優勢的修改與面向</h4>
                                <ol className="advantages">
                                  {analysis.advice.advantages.map((adv, i) => (
                                    <li key={i} className={`adv adv-${adv.favored}`}>
                                      <div className="adv-head">
                                        <span className="adv-aspect">{adv.aspect}</span>
                                        <span className="adv-favored">{FAVORED[adv.favored]}</span>
                                      </div>
                                      <div className="adv-changes">
                                        {adv.changes.map((n) => (
                                          <button
                                            key={n}
                                            onClick={() => {
                                              setListOpen(true);
                                              setOpenItems((prev) => new Set(prev).add(n));
                                              document.getElementById(`chg-${n}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
                                            }}
                                          >
                                            第 {n + 1} 處
                                          </button>
                                        ))}
                                      </div>
                                      <p>{adv.detail}</p>
                                    </li>
                                  ))}
                                </ol>
                              </>
                            )}

                            <h4>整體說明</h4>
                            <p>{analysis.advice.summary}</p>
                            <h4>原件與修改後的法律差異</h4>
                            <ul>{analysis.advice.differences.map((d, i) => <li key={i}>{d}</li>)}</ul>
                            <h4>對甲方</h4>
                            <p>{analysis.advice.forPartyA}</p>
                            <h4>對乙方</h4>
                            <p>{analysis.advice.forPartyB}</p>
                            <h4>建議</h4>
                            <ol className="recs">
                              {analysis.advice.recommendations.map((r, i) =>
                                typeof r === "string" ? (
                                  // 舊格式：只有一句話
                                  <li key={i} className="rec">
                                    <p>{r}</p>
                                  </li>
                                ) : (
                                  <li key={i} className={`rec rec-${r.action}`}>
                                    <div className="rec-head">
                                      <span className="rec-title">{r.title}</span>
                                      <span className="rec-action">{ACTION[r.action]}</span>
                                    </div>
                                    {r.changes.length > 0 && (
                                      <div className="adv-changes">
                                        {r.changes.map((n) => (
                                          <button key={n} onClick={() => jumpToChange(n)}>第 {n + 1} 處</button>
                                        ))}
                                      </div>
                                    )}
                                    <p>{r.detail}</p>
                                    {r.laws.length > 0 && (
                                      <div className="rec-laws">
                                        <span className="rec-laws-label">相關法條參考</span>
                                        {r.laws.map((law, li) => <LawRefChip key={li} law={law} />)}
                                      </div>
                                    )}
                                  </li>
                                ),
                              )}
                            </ol>
                            {analysis.advice.recommendations.some((r) => typeof r === "string") && (
                              <p className="hint">這份建議是舊格式，按上方「重新 AI 法律建議分析」可以取得逐條建議和法條全文。</p>
                            )}
                            {analysis.advice.laws.length > 0 && (
                              <>
                                <h4>相關法條</h4>
                                <p>{analysis.advice.laws.join("、")}</p>
                              </>
                            )}
                            <p className="disclaimer">
                              AI 分析（{new Date(analysis.createdAt).toLocaleString("zh-TW", { hour12: false })}），僅供參考，不是律師意見。重要決定請再找律師確認。
                            </p>                          </>
                        )}
                      </div>
                    )}
                  </section>
                </>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
