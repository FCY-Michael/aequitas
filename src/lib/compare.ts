/**
 * ② 版本比對的核心：畫面（CompareView）和 AI 法律分析（/analyze）都用這裡，
 * 所以「第幾處修改」在兩邊是同一個。
 */
import DiffMatchPatch from "diff-match-patch";
import type { CaseVersion } from "./case-types";
import { blocksToPlain, markdownToBlocks, type Block } from "./doc-blocks";
import { clauseAt } from "./text";

export type Change = {
  index: number;
  clause: string;
  removed: string;
  added: string;
  /** 修改處前後的字，讓人（和 AI）看得出改的是哪一句 */
  before: string;
  after: string;
};

export type RedlineData = {
  inserted: Int32Array;
  deletedAt: Map<number, { change: number; text: string }[]>;
};

/** 舊資料只有純文字時，照行的樣子推回文件結構。 */
function plainToBlocks(plain: string): Block[] {
  return plain.split("\n").map((line, i): Block => {
    if (i === 0) return { type: "title", text: line };
    if (/^第[一二三四五六七八九十百零〇\d]+條/.test(line)) return { type: "heading", text: line };
    const num = line.match(/^(\d+)\. (.*)$/);
    if (num) return { type: "item", marker: `${num[1]}. `, depth: 0, text: num[2] };
    if (line.startsWith("・")) return { type: "item", marker: "・", depth: 0, text: line.slice(1) };
    return { type: "para", text: line };
  });
}

export const blocksOf = (v: CaseVersion) => (v.markdown ? markdownToBlocks(v.markdown) : plainToBlocks(v.plain));

const CONTEXT = 30;

/** 一個字一個字比對（中文沒有空格，不能用單字比對），再把結果對到比對版的位置上。 */
export function compareBlocks(baseBlocks: Block[], targetBlocks: Block[]) {
  const base = blocksToPlain(baseBlocks);
  const target = blocksToPlain(targetBlocks);
  const dmp = new DiffMatchPatch();
  const diffs = dmp.diff_main(base, target);
  dmp.diff_cleanupSemantic(diffs);

  const changes: Change[] = [];
  const inserted = new Int32Array(target.length + 1).fill(-1);
  const deletedAt: RedlineData["deletedAt"] = new Map();
  let basePos = 0;
  let targetPos = 0;
  let current: Change | null = null;

  for (const [op, text] of diffs) {
    if (op === 0) {
      if (current) current.after = text.slice(0, CONTEXT).split("\n")[0];
      current = null;
      basePos += text.length;
      targetPos += text.length;
      continue;
    }
    if (!current) {
      const before = base.slice(Math.max(0, basePos - CONTEXT), basePos).split("\n").at(-1) ?? "";
      current = { index: changes.length, clause: clauseAt(base, basePos), removed: "", added: "", before, after: "" };
      changes.push(current);
    }
    if (op === -1) {
      current.removed += text;
      basePos += text.length;
      const list = deletedAt.get(targetPos) ?? [];
      list.push({ change: current.index, text });
      deletedAt.set(targetPos, list);
    } else {
      current.added += text;
      inserted.fill(current.index, targetPos, targetPos + text.length);
      targetPos += text.length;
    }
  }
  return { base, target, changes, redline: { inserted, deletedAt } as RedlineData };
}
