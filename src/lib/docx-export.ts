import "server-only";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { markdownToBlocks, type Block } from "./doc-blocks";
import { DOC_STYLE as S } from "./doc-style";

/** pt → Word 用的單位 */
const halfPt = (pt: number) => Math.round(pt * 2);
const twip = (pt: number) => Math.round(pt * 20);
const lineSpacing = { line: Math.round(240 * S.lineHeight), before: 0, after: 0 };

const run = (text: string, size: number, bold = false) =>
  new TextRun({ text, size: halfPt(size), bold, color: S.colors.ink });

function tableBlock(rows: string[][]) {
  const cols = Math.max(...rows.map((r) => r.length));
  const border = { style: BorderStyle.SINGLE, size: 4, color: S.colors.tableBorder };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: { top: border, bottom: border, left: border, right: border, insideHorizontal: border, insideVertical: border },
    rows: rows.map(
      (cells, rowIndex) =>
        new TableRow({
          tableHeader: rowIndex === 0,
          children: Array.from({ length: cols }, (_, c) =>
            new TableCell({
              width: { size: Math.floor(100 / cols), type: WidthType.PERCENTAGE },
              shading: rowIndex === 0 ? { type: ShadingType.CLEAR, color: "auto", fill: S.colors.tableHeader } : undefined,
              margins: { top: twip(5), bottom: twip(5), left: twip(5), right: twip(5) },
              children: [
                new Paragraph({ children: [run(cells[c] ?? "", S.size.table)], spacing: { line: Math.round(240 * 1.6) } }),
              ],
            }),
          ),
        }),
    ),
  });
}

function toDocx(block: Block): (Paragraph | Table)[] {
  switch (block.type) {
    case "title":
      return [
        new Paragraph({
          heading: HeadingLevel.TITLE,
          alignment: AlignmentType.CENTER,
          children: [run(block.text, S.size.title)],
          spacing: { ...lineSpacing, after: twip(S.space.afterTitle) },
        }),
      ];
    case "heading":
      return [
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          children: [run(block.text, S.size.heading)],
          spacing: { ...lineSpacing, before: twip(S.space.beforeHeading) },
        }),
      ];
    case "item": {
      // 條號寫成文字（不用 Word 自動編號），對方改完回傳時抽出來的文字才對得上。
      const indent = twip(S.indentPerLevel * block.depth);
      const hanging = twip(block.marker === "・" ? S.size.body : S.size.body * 1.4);
      return [
        new Paragraph({
          children: [run(block.marker, S.size.body), run(block.text, S.size.body)],
          indent: { left: indent + hanging, hanging },
          spacing: lineSpacing,
        }),
      ];
    }
    case "para":
      return [new Paragraph({ children: [run(block.text, S.size.body)], spacing: lineSpacing })];
    case "table":
      return [tableBlock(block.rows), new Paragraph({ children: [], spacing: { after: twip(S.space.afterTable) } })];
  }
}

/** Markdown 轉 Word，排版規則和 ③ 的 PDF 一樣（字型、字級、行距、邊界、表格）。 */
export async function markdownToDocx(markdown: string, title: string): Promise<Uint8Array> {
  const font = { ascii: S.font, eastAsia: S.font, hAnsi: S.font, cs: S.font };
  const doc = new Document({
    title,
    styles: {
      default: {
        document: { run: { font, size: halfPt(S.size.body), color: S.colors.ink } },
        title: { run: { font, size: halfPt(S.size.title), bold: false, color: S.colors.ink } },
        heading2: { run: { font, size: halfPt(S.size.heading), bold: false, color: S.colors.ink } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: twip(S.page.width), height: twip(S.page.height) },
            margin: { top: twip(S.margin.top), bottom: twip(S.margin.bottom), left: twip(S.margin.left), right: twip(S.margin.right) },
          },
        },
        children: markdownToBlocks(markdown).flatMap(toDocx),
      },
    ],
  });
  return new Uint8Array(await Packer.toBuffer(doc));
}
