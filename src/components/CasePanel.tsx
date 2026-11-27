"use client";

import { useEffect, useState } from "react";
import type { CaseSummary, CaseVersion, ContractCase } from "@/lib/case-types";

type Props = {
  currentCase: ContractCase | null;
  onCaseChange: (c: ContractCase | null) => void;
  getMarkdown: () => string;
  defaultTitle: string;
};

export const docxUrl = (caseId: string, version: CaseVersion) =>
  `/api/cases/${caseId}/versions/${version.id}/docx`;

async function asJson<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(await res.text());
  return (await res.json()) as T;
}

/** 起草頁右側的「案件」區塊：建立或選擇案件、把目前內容存成新版本、下載 Word。 */
export default function CasePanel({ currentCase, onCaseChange, getMarkdown, defaultTitle }: Props) {
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/cases")
      .then((res) => asJson<CaseSummary[]>(res))
      .then(setCases)
      .catch(() => setCases([]));
  }, [currentCase?.id, currentCase?.versions.length]);

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const create = () =>
    run(async () => {
      const name = title.trim() || defaultTitle;
      const created = await asJson<ContractCase>(
        await fetch("/api/cases", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: name }),
        }),
      );
      onCaseChange(created);
      setTitle("");
    });

  const choose = (id: string) =>
    run(async () => {
      onCaseChange(id ? await asJson<ContractCase>(await fetch(`/api/cases/${id}`)) : null);
    });

  const saveVersion = () =>
    run(async () => {
      if (!currentCase) return;
      const { contractCase } = await asJson<{ contractCase: ContractCase }>(
        await fetch(`/api/cases/${currentCase.id}/versions`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ markdown: getMarkdown(), note }),
        }),
      );
      onCaseChange(contractCase);
      setNote("");
    });

  const latestMine = currentCase?.versions.filter((v) => v.source === "mine").at(-1);

  return (
    <section className="panel">
      <h2>案件</h2>
      <label htmlFor="case-select">建立新案件，或選擇已有的案件</label>
      <select id="case-select" value={currentCase?.id ?? ""} onChange={(e) => choose(e.target.value)} disabled={busy}>
        <option value="">＋ 建立新案件</option>
        {cases.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}（{c.versionCount} 版）
          </option>
        ))}
      </select>

      {!currentCase && (
        <>
          <label htmlFor="case-title">新案件名稱（不填就用下方起草的甲乙方與合約類型）</label>
          <input id="case-title" placeholder={defaultTitle} value={title} onChange={(e) => setTitle(e.target.value)} />
          <button className="secondary" onClick={create} disabled={busy}>建立案件</button>
        </>
      )}

      {currentCase && (
        <>
          <label htmlFor="version-note">版本備註（可不填）</label>
          <input id="version-note" placeholder="例如：第一次寄給對方" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="secondary" onClick={saveVersion} disabled={busy}>
            存成 v{currentCase.versions.length + 1}
          </button>
          {latestMine && (
            <a className="download" href={docxUrl(currentCase.id, latestMine)} download>
              下載 Word（v{latestMine.number}）
            </a>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
