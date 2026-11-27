"use client";

import dynamic from "next/dynamic";
import { useCallback, useRef, useState } from "react";
import type { ContractCase } from "@/lib/case-types";
import CasePanel from "./CasePanel";
import CompareView from "./CompareView";
import type { EditorApi, SelectionChip } from "./ContractEditor";
import FinalizePanel from "./FinalizePanel";
import VerifyView from "./VerifyView";

type Tab = "draft" | "compare" | "final" | "verify";

const ContractEditor = dynamic(() => import("./ContractEditor"), {
  ssr: false,
  loading: () => <div className="editor-loading">編輯器載入中…</div>,
});

/** 使用說明放在編輯器外面，不放進合約內容裡，免得被存成合約版本。 */
function EditorHint() {
  return (
    <div className="editor-hint">
      <strong>怎麼開始：</strong>在右邊填寫合約條件，按「起草公平初稿」，AI 會先寫一份對雙方都公平的版本。
      已經有合約的話，也可以用右邊的「上傳文件到編輯器」載入 Word 或 PDF。
      起草或載入後，框選任何一段文字，按浮動工具列上的「加入對話」，就能請 AI 只修改那一段。
    </div>
  );
}

type Message = { role: "user" | "assistant"; content: string; quote?: string };

/** 對話泡泡只需要把 **粗體** 顯示出來，其他 Markdown 照原文顯示。 */
function renderBold(text: string) {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));
}

/** 讀取文字串流，每收到一段就呼叫 onText（傳目前累積的全文）。 */
async function readStream(res: Response, onText: (full: string) => void) {
  if (!res.ok || !res.body) throw new Error(await res.text());
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let full = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    full += decoder.decode(value, { stream: true });
    onText(full);
  }
  return full;
}

export default function Workspace() {
  const editorRef = useRef<EditorApi | null>(null);
  const [ready, setReady] = useState(false);

  const [contractType, setContractType] = useState("設計服務合約");
  const [partyA, setPartyA] = useState("");
  const [partyB, setPartyB] = useState("");
  const [terms, setTerms] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState("");

  const [chip, setChip] = useState<SelectionChip | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [prompt, setPrompt] = useState("");
  const [chatting, setChatting] = useState(false);
  const [error, setError] = useState("");

  const [tab, setTab] = useState<Tab>("draft");
  const [currentCase, setCurrentCase] = useState<ContractCase | null>(null);

  /** 切換分頁時重新讀一次案件，才看得到別處（別的分頁、別的視窗）新增的版本和紀錄。 */
  function switchTab(next: Tab) {
    setTab(next);
    if (!currentCase) return;
    fetch(`/api/cases/${currentCase.id}`)
      .then((res) => (res.ok ? (res.json() as Promise<ContractCase>) : null))
      .then((fresh) => fresh && setCurrentCase(fresh))
      .catch(() => {});
  }

  const handleReady = useCallback((api: EditorApi) => {
    editorRef.current = api;
    setReady(true);
  }, []);

  const handleAddSelection = useCallback((next: SelectionChip) => {
    setChip(next);
    setError("");
  }, []);

  async function draft() {
    const editor = editorRef.current;
    if (!editor || drafting) return;
    setDrafting(true);
    setError("");
    setChip(null);
    editor.setReadonly(true);
    let lastPaint = 0;
    try {
      const res = await fetch("/api/draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contractType, partyA, partyB, terms }),
      });
      const full = await readStream(res, (text) => {
        const now = Date.now();
        if (now - lastPaint > 400) {
          lastPaint = now;
          editor.setMarkdown(text);
        }
      });
      editor.setMarkdown(full);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      editor.setReadonly(false);
      setDrafting(false);
    }
  }

  /** 上傳文件到編輯器：例如對方回傳的 Word，載入後可以框選段落請 AI 修改。 */
  async function importFile(input: HTMLInputElement) {
    const editor = editorRef.current;
    const file = input.files?.[0];
    if (!editor || !file || importing) return;
    if (editor.getMarkdown().trim() && !window.confirm(`編輯器裡的內容會被「${file.name}」取代。確定要載入嗎？`)) {
      input.value = "";
      return;
    }
    setImporting(true);
    setError("");
    setChip(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch("/api/import", { method: "POST", body: form });
      if (!res.ok) throw new Error(await res.text());
      const { markdown } = (await res.json()) as { markdown: string };
      editor.setMarkdown(markdown);
      setImported(file.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      input.value = "";
      setImporting(false);
    }
  }

  async function send() {
    const editor = editorRef.current;
    const text = prompt.trim();
    if (!editor || !text || chatting) return;
    setError("");

    if (chip) {
      const ok = editor.runEdit(chip, text);
      if (!ok) {
        setError("框選的內容已經改變了，請重新框選後再加入對話。");
        setChip(null);
        return;
      }
      setMessages((m) => [
        ...m,
        { role: "user", content: text, quote: chip.text },
        { role: "assistant", content: "已在編輯器裡標出修改。請在編輯器按「接受」或「退回」。" },
      ]);
      setChip(null);
      setPrompt("");
      return;
    }

    const history: Message[] = [...messages, { role: "user", content: text }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setPrompt("");
    setChatting(true);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          document: editor.getMarkdown(),
          messages: history.map(({ role, content }) => ({ role, content })),
        }),
      });
      await readStream(res, (full) => {
        setMessages([...history, { role: "assistant", content: full }]);
      });
    } catch (e) {
      setMessages(history);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setChatting(false);
    }
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">Æ</span>
          <span className="brand-name">Aequitas</span>
          <span className="brand-sub">公平合約起草</span>
        </div>
        <nav className="tabs" aria-label="階段">
          <button className={tab === "draft" ? "on" : ""} aria-current={tab === "draft" ? "page" : undefined} onClick={() => switchTab("draft")}>
            ① 起草與協作
          </button>
          <button className={tab === "compare" ? "on" : ""} aria-current={tab === "compare" ? "page" : undefined} onClick={() => switchTab("compare")}>
            ② 版本比對{currentCase ? `（${currentCase.versions.length}）` : ""}
          </button>
          <button className={tab === "final" ? "on" : ""} aria-current={tab === "final" ? "page" : undefined} onClick={() => switchTab("final")}>
            ③ 定稿{currentCase?.final ? " ✓" : ""}
          </button>
          <button className={tab === "verify" ? "on" : ""} aria-current={tab === "verify" ? "page" : undefined} onClick={() => switchTab("verify")}>
            ④ 回簽驗證
          </button>
        </nav>
      </header>

      {tab === "compare" && (
        <div className="compare-wrap">
          <CompareView contractCase={currentCase} onCaseChange={setCurrentCase} />
        </div>
      )}

      {tab === "final" && (
        <div className="final-wrap">
          {currentCase ? (
            <FinalizePanel contractCase={currentCase} onCaseChange={setCurrentCase} />
          ) : (
            <div className="compare-empty">
              <h2>還沒有選案件</h2>
              <p>先到「① 起草與協作」，在右側「案件」區塊建立或選擇一個案件。</p>
            </div>
          )}
        </div>
      )}

      {tab === "verify" && (
        <div className="final-wrap verify-wrap">
          {currentCase ? (
            <VerifyView contractCase={currentCase} onCaseChange={setCurrentCase} />
          ) : (
            <div className="compare-empty">
              <h2>還沒有選案件</h2>
              <p>先到「① 起草與協作」，在右側「案件」區塊建立或選擇一個案件。</p>
            </div>
          )}
        </div>
      )}

      <main className="paper-wrap" hidden={tab !== "draft"}>
        <EditorHint />
        <div className="paper">
          <ContractEditor
            initialValue=""
            onReady={handleReady}
            onAddSelection={handleAddSelection}
          />
        </div>
      </main>

      <aside className="side" hidden={tab !== "draft"}>
        <CasePanel
          currentCase={currentCase}
          onCaseChange={setCurrentCase}
          getMarkdown={() => editorRef.current?.getMarkdown() ?? ""}
          defaultTitle={[partyA.trim(), partyB.trim(), contractType.trim()].filter(Boolean).join(" ") || "新合約"}
        />
        <section className="panel">
          <h2>起草公平初稿</h2>
          <label htmlFor="contract-type">合約類型</label>
          <input id="contract-type" value={contractType} onChange={(e) => setContractType(e.target.value)} />
          <div className="two">
            <div>
              <label htmlFor="party-a">甲方（委託方）</label>
              <input id="party-a" placeholder="例如：A 股份有限公司" value={partyA} onChange={(e) => setPartyA(e.target.value)} />
            </div>
            <div>
              <label htmlFor="party-b">乙方（受託方）</label>
              <input id="party-b" placeholder="例如：陳小姐設計工作室" value={partyB} onChange={(e) => setPartyB(e.target.value)} />
            </div>
          </div>
          <label htmlFor="terms">重點條件</label>
          <textarea
            id="terms"
            rows={3}
            placeholder="例如：年度設計案，總價新臺幣 60 萬元，分三期付款，每月交件 4 次"
            value={terms}
            onChange={(e) => setTerms(e.target.value)}
          />
          <button className="primary" onClick={draft} disabled={!ready || drafting || !contractType.trim()}>
            {drafting ? "AI 起草中…（會先查法條）" : "起草公平初稿"}
          </button>
        </section>

        <section className="panel">
          <h2>上傳文件到編輯器</h2>
          <p className="hint">已經有合約（例如對方回傳的 Word）？上傳後會載入左邊的編輯器，就能框選段落請 AI 修改，改完再按上面的「存成 vN」。PDF 裡的表格可能會亂掉，有 Word 檔請優先用 Word。</p>
          <label htmlFor="import-file">選擇檔案（.docx、.pdf、.md、.txt）</label>
          <input
            id="import-file"
            type="file"
            accept=".docx,.pdf,.md,.txt"
            disabled={!ready || importing || drafting}
            onChange={(e) => importFile(e.currentTarget)}
          />
          {importing && <p className="hint">讀取中…</p>}
          {!importing && imported && <p className="hint">已載入：{imported}</p>}
        </section>

        <section className="panel chat">
          <h2>AI 協作</h2>
          <div className="messages" aria-live="polite">
            {messages.length === 0 && (
              <p className="hint">問合約相關的問題，或框選段落按「加入對話」，請 AI 只改那一段。</p>
            )}
            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.role}`}>
                {m.quote && <blockquote>{m.quote}</blockquote>}
                <p>{m.content ? renderBold(m.content) : "…"}</p>
              </div>
            ))}
          </div>

          {error && <p className="error">{error}</p>}

          {chip && (
            <div className="chip">
              <span className="chip-label">框選的段落</span>
              <span className="chip-text">{chip.text}</span>
              <button className="chip-x" aria-label="移除框選段落" onClick={() => setChip(null)}>×</button>
            </div>
          )}

          <div className="composer">
            <textarea
              id="prompt"
              rows={3}
              placeholder={chip ? "這段要怎麼改？例如：付款改成簽約先付 50%" : "問 AI 一個問題…"}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) send();
              }}
            />
            <button className="primary" onClick={send} disabled={!ready || chatting || !prompt.trim()}>
              {chip ? "修改這段" : chatting ? "回答中…" : "送出"}
            </button>
          </div>
        </section>
      </aside>
    </div>
  );
}
