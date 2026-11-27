/**
 * 比對用的純文字。
 * 我方版本存 Markdown，對方回傳的是 Word 或文字檔，兩邊都先轉成同一種純文字再比對，
 * 這樣排版符號（#、**、清單編號）不會被當成「被修改」。
 */
import { blocksToPlain, markdownToBlocks } from "./doc-blocks";

export { isTableDivider, tableCells } from "./doc-blocks";

/** 統一空白：每行去頭尾空白、拿掉空行、全形空白當成一般空白。 */
export function normalizePlain(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[　\t ]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n");
}

/** 跟正式文件結構產生的純文字一模一樣，比對畫面的位置才對得上。 */
export const markdownToPlain = (markdown: string) => blocksToPlain(markdownToBlocks(markdown));

/** 找出某個位置屬於哪一條（往前找最近的「第 X 條」那一行）。 */
export function clauseAt(text: string, position: number) {
  const before = text.slice(0, position);
  const lines = before.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = lines[i].match(/^第[一二三四五六七八九十百零〇\d]+條.*/);
    if (match) return match[0].slice(0, 24);
  }
  return "合約開頭";
}
