/**
 * 合約的「正式文件結構」。
 * 同一份 Markdown 先轉成這些區塊，再由各處照同一套規則排版：
 * ② 比對畫面、下載的 Word、③ 的 PDF 都用它，所以三者格式一致。
 * 比對用的純文字也從這裡產生，畫面上的位置才對得上。
 */

export type Block =
  | { type: "title"; text: string }
  | { type: "heading"; text: string }
  | { type: "item"; marker: string; depth: number; text: string }
  | { type: "para"; text: string }
  | { type: "table"; rows: string[][] };

/** 統一空白：全形空白、tab 都當成一個空白，去頭尾。 */
export const normSpace = (s: string) => s.replace(/[　\t ]+/g, " ").trim();

/** 行內 Markdown 拿掉：粗體、斜體、跳脫字元。 */
export function stripInline(s: string) {
  return s
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/(^|[^*])\*(?!\s)(.+?)\*/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!>|])/g, "$1");
}

/** Markdown 表格的一列：| a | b | → ["a", "b"] */
export function tableCells(line: string): string[] | null {
  const t = line.trim();
  if (!t.startsWith("|") || !t.endsWith("|") || t.length < 2) return null;
  return t.slice(1, -1).split("|").map((cell) => cell.trim());
}

/** 表格標題下面那一列：| --- | :---: | */
export const isTableDivider = (line: string) =>
  (tableCells(line) ?? ["x"]).every((cell) => /^:?-{3,}:?$/.test(cell));

export function markdownToBlocks(markdown: string): Block[] {
  const blocks: Block[] = [];
  let table: string[][] | null = null;
  const flush = () => {
    if (table) blocks.push({ type: "table", rows: table });
    table = null;
  };

  for (const raw of markdown.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trimEnd();
    const cells = tableCells(line);
    if (cells) {
      if (!isTableDivider(line)) (table ??= []).push(cells.map((c) => normSpace(stripInline(c))));
      continue;
    }
    flush();
    if (!line.trim() || /^\s*([-*_]\s*){3,}$/.test(line)) continue;

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (heading) {
      const text = normSpace(stripInline(heading[2]));
      if (text) blocks.push({ type: heading[1].length === 1 ? "title" : "heading", text });
      continue;
    }

    const list = line.match(/^(\s*)(\d+[.)]|[-*+])\s+(.*)$/);
    if (list) {
      const depth = Math.floor(list[1].replace(/\t/g, "  ").length / 2);
      const marker = /\d/.test(list[2]) ? `${list[2].replace(/[.)]$/, "")}. ` : "・";
      blocks.push({ type: "item", marker, depth, text: normSpace(stripInline(list[3])) });
      continue;
    }

    const text = normSpace(stripInline(line.replace(/^\s*>\s?/, "")));
    if (text) blocks.push({ type: "para", text });
  }
  flush();
  return blocks;
}

/** 每個區塊在純文字裡占哪幾行（表格每格一行，跟 Word 表格抽出來的文字一樣）。 */
export function blockLines(block: Block): string[] {
  switch (block.type) {
    case "table":
      return block.rows.flat().filter(Boolean);
    case "item":
      return [normSpace(block.marker + block.text)].filter(Boolean);
    default:
      return [block.text].filter(Boolean);
  }
}

export const blocksToPlain = (blocks: Block[]) => blocks.flatMap(blockLines).join("\n");
