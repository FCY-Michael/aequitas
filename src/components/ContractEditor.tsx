"use client";

import { useEffect, useRef } from "react";
import { Crepe } from "@milkdown/crepe";
import type { AIProvider } from "@milkdown/crepe/feature/ai";
import { Milkdown, MilkdownProvider, useEditor } from "@milkdown/react";
import { editorViewCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { TextSelection } from "@milkdown/kit/prose/state";
import { callCommand, replaceAll } from "@milkdown/kit/utils";

import "@milkdown/crepe/theme/common/style.css";
import "@milkdown/crepe/theme/frame.css";

/** 使用者框選後加入對話的一段文字，記下在文件裡的位置。 */
export type SelectionChip = { from: number; to: number; text: string };

export type EditorApi = {
  getMarkdown: () => string;
  setMarkdown: (markdown: string) => void;
  setReadonly: (readonly: boolean) => void;
  /** 回傳 false 代表框選的內容已經變了，要使用者重新框選。 */
  runEdit: (chip: SelectionChip, instruction: string) => boolean;
};

type Props = {
  initialValue: string;
  onReady: (api: EditorApi) => void;
  onAddSelection: (chip: SelectionChip) => void;
};

const CHAT_ICON = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/><path d="M12 9v6M9 12h6"/></svg>`;

function readSelection(ctx: Ctx): SelectionChip {
  const view = ctx.get(editorViewCtx);
  const { from, to } = view.state.selection;
  return { from, to, text: view.state.doc.textBetween(from, to, "\n") };
}

/** 開頭的條號或清單符號（「2. 」「- 」「## 」），單段修改時要拿掉。 */
const LEADING_MARKER = /^\s*(?:\d+[.)]|[-*+]|#{1,6})\s+/;

/**
 * 把 /api/edit 的文字串流轉給 Milkdown，Milkdown 會邊收邊顯示差異。
 *
 * 框選的是一段（沒有換行，例如清單裡的某一項）時，AI 的結果也只能是一段：
 * 換行會讓 Milkdown 把結果拆成好幾個區塊，清單就被切斷（多出空項目、後面重新編號）。
 * 所以這時把換行換成空格，並拿掉開頭多帶的條號。
 */
const editProvider: AIProvider = async function* (context, signal) {
  const res = await fetch("/api/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(context),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(await res.text());
  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  const singleParagraph = !context.selection.trim().includes("\n");
  let head = ""; // 開頭先收一小段，確認有沒有多帶條號
  let headDone = !singleParagraph;
  const clean = (s: string) => (singleParagraph ? s.replace(/\s*\n+\s*/g, " ") : s);

  while (true) {
    const { done, value } = await reader.read();
    const chunk = done ? "" : decoder.decode(value, { stream: true });
    if (!headDone) {
      head += chunk;
      if (head.trim().length < 8 && !done) continue;
      headDone = true;
      const selectionHasMarker = LEADING_MARKER.test(context.selection);
      const out = clean(selectionHasMarker ? head.trimStart() : head.replace(LEADING_MARKER, "")).trimStart();
      if (out) yield out;
    } else if (chunk) {
      yield clean(chunk);
    }
    if (done) break;
  }
};

function EditorInner({ initialValue, onReady, onAddSelection }: Props) {
  const crepeRef = useRef<Crepe | null>(null);
  const onAddRef = useRef(onAddSelection);
  const onReadyRef = useRef(onReady);
  useEffect(() => {
    onAddRef.current = onAddSelection;
    onReadyRef.current = onReady;
  });

  const { loading, get } = useEditor((root) => {
    const crepe = new Crepe({
      root,
      defaultValue: initialValue,
      features: { [Crepe.Feature.AI]: true },
      featureConfigs: {
        [Crepe.Feature.Placeholder]: { text: "在這裡輸入合約內容…" },
        [Crepe.Feature.Toolbar]: {
          buildToolbar: (builder) => {
            builder.addGroup("aequitas", "Aequitas").addItem("add-to-chat", {
              icon: CHAT_ICON,
              label: "加入對話",
              active: () => false,
              onRun: (ctx) => {
                const chip = readSelection(ctx);
                if (chip.text.trim()) onAddRef.current(chip);
              },
            });
          },
        },
        [Crepe.Feature.AI]: {
          provider: editProvider,
          diffReviewOnEnd: true,
          instructionPlaceholder: "告訴 AI 這段要怎麼改…",
          submitButtonLabel: "送出",
          diff: { acceptLabel: "接受", rejectLabel: "退回" },
          diffActions: { acceptAllLabel: "全部接受", rejectAllLabel: "全部退回", retryLabel: "重試" },
          streamingIndicator: { fallbackLabel: "AI 修改中", cancelHint: "按 Esc 取消" },
        },
      },
    });
    crepeRef.current = crepe;
    return crepe;
  }, []);

  useEffect(() => {
    if (loading) return;
    const editor = get();
    const crepe = crepeRef.current;
    if (!editor || !crepe) return;

    onReadyRef.current({
      getMarkdown: () => crepe.getMarkdown(),
      setMarkdown: (markdown) => editor.action(replaceAll(markdown)),
      setReadonly: (readonly) => crepe.setReadonly(readonly),
      runEdit: (chip, instruction) => {
        let stillSame = false;
        editor.action((ctx) => {
          const view = ctx.get(editorViewCtx);
          const { doc } = view.state;
          if (chip.to > doc.content.size) return;
          if (doc.textBetween(chip.from, chip.to, "\n") !== chip.text) return;
          stillSame = true;
          view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, chip.from, chip.to)));
          view.focus();
        });
        if (!stillSame) return false;
        // 用指令名稱呼叫：從 "@milkdown/crepe/feature/ai" 匯入的 runAICmd 是另一份打包，
        // 它的 key 沒有註冊在這個編輯器裡。"RunAI" 是 Crepe 內部註冊的名稱。
        editor.action(callCommand("RunAI", { instruction, label: "AI 修改中" }));
        return true;
      },
    });
  }, [loading, get]);

  return <Milkdown />;
}

export default function ContractEditor(props: Props) {
  return (
    <MilkdownProvider>
      <EditorInner {...props} />
    </MilkdownProvider>
  );
}
