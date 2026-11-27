import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { P12Signer } from "@signpdf/signer-p12";
import { pdflibAddPlaceholder } from "@signpdf/placeholder-pdf-lib";
import signpdf from "@signpdf/signpdf";
import { degrees, PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { markdownToBlocks } from "./doc-blocks";
import { DOC_STYLE as S } from "./doc-style";
import { CERT_PASSPHRASE, getSigningP12 } from "./signing-cert";

/**
 * 預設用專案 fonts/ 裡的思源宋體（Noto Serif TC，SIL OFL 授權，可隨專案散布）。要換字型用 AEQUITAS_PDF_FONT 指定 .ttf。
 * 不用標楷體（kaiu.ttf）：它靠 TrueType 微調指令拼出筆畫，很多 PDF 閱讀器不執行，字會亂掉。
 */
const FONT_PATH = process.env.AEQUITAS_PDF_FONT || path.join(process.cwd(), "fonts", "NotoSerifTC-VF.ttf");

const PAGE = S.page;
const MARGIN = S.margin;
const CONTENT_WIDTH = PAGE.width - MARGIN.left - MARGIN.right;
const hex = (h: string) => rgb(parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255);
const INK = hex(S.colors.ink);

/** 照寬度一個字一個字換行（中文沒有空格可以斷）。 */
function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const ch of text) {
    if (line && font.widthOfTextAtSize(line + ch, size) > width) {
      lines.push(line);
      line = ch.trim() ? ch : "";
    } else {
      line += ch;
    }
  }
  if (line || lines.length === 0) lines.push(line);
  return lines;
}

class Layout {
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = 0;
  constructor(private doc: PDFDocument, private font: PDFFont) {
    this.newPage();
  }
  newPage() {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.pages.push(this.page);
    this.y = PAGE.height - MARGIN.top;
  }
  ensure(height: number) {
    if (this.y - height < MARGIN.bottom) this.newPage();
  }
  gap(height: number) {
    this.y -= height;
  }
  text(text: string, opts: { size: number; indent?: number; hanging?: string; center?: boolean }) {
    const { size, indent = 0, hanging = "", center = false } = opts;
    const lead = size * S.lineHeight;
    const markerWidth = hanging ? this.font.widthOfTextAtSize(hanging, size) : 0;
    const width = CONTENT_WIDTH - indent - markerWidth;
    wrap(text, this.font, size, width).forEach((line, i) => {
      this.ensure(lead);
      const x = center
        ? (PAGE.width - this.font.widthOfTextAtSize(line, size)) / 2
        : MARGIN.left + indent + markerWidth;
      if (i === 0 && hanging) {
        this.page.drawText(hanging, { x: MARGIN.left + indent, y: this.y - size, size, font: this.font, color: INK });
      }
      this.page.drawText(line, { x, y: this.y - size, size, font: this.font, color: INK });
      this.y -= lead;
    });
  }
  table(rows: string[][]) {
    const size = S.size.table;
    const lead = size * 1.6;
    const pad = 5;
    const cols = Math.max(...rows.map((r) => r.length));
    const colWidth = CONTENT_WIDTH / cols;
    rows.forEach((row, rowIndex) => {
      const cellLines = Array.from({ length: cols }, (_, c) =>
        wrap(row[c] ?? "", this.font, size, colWidth - pad * 2),
      );
      const height = Math.max(...cellLines.map((l) => l.length)) * lead + pad * 2;
      this.ensure(height);
      for (let c = 0; c < cols; c++) {
        const x = MARGIN.left + c * colWidth;
        this.page.drawRectangle({
          x,
          y: this.y - height,
          width: colWidth,
          height,
          borderColor: hex(S.colors.tableBorder),
          borderWidth: 0.6,
          color: rowIndex === 0 ? hex(S.colors.tableHeader) : undefined,
        });
        cellLines[c].forEach((line, i) => {
          this.page.drawText(line, { x: x + pad, y: this.y - pad - size - i * lead, size, font: this.font, color: INK });
        });
      }
      this.y -= height;
    });
    this.gap(S.space.afterTable);
  }
}

/** 照正式文件結構排版，規則跟 Word 匯出、② 比對畫面一樣。 */
function layoutMarkdown(layout: Layout, markdown: string) {
  for (const block of markdownToBlocks(markdown)) {
    switch (block.type) {
      case "title":
        layout.text(block.text, { size: S.size.title, center: true });
        layout.gap(S.space.afterTitle);
        break;
      case "heading":
        layout.gap(S.space.beforeHeading);
        layout.text(block.text, { size: S.size.heading });
        break;
      case "item":
        layout.text(block.text, { size: S.size.body, indent: S.indentPerLevel * block.depth, hanging: block.marker });
        break;
      case "para":
        layout.text(block.text, { size: S.size.body });
        break;
      case "table":
        layout.table(block.rows);
        break;
    }
  }
}

function stampPages(pages: PDFPage[], font: PDFFont, caseId: string, contentHash: string) {
  const shortCase = caseId.slice(0, 8).toUpperCase();
  const shortHash = contentHash.slice(0, 8).toUpperCase();
  pages.forEach((page, i) => {
    // 浮水印：斜放的淡字，標出最終版、案件編號、內容指紋。
    const mark = "Aequitas 最終版";
    const size = 44;
    page.drawText(mark, {
      x: 120,
      y: 260,
      size,
      font,
      color: rgb(0.7, 0.2, 0.15),
      opacity: 0.11,
      rotate: degrees(35),
    });
    page.drawText(`案件 ${shortCase}・內容指紋 ${shortHash}`, {
      x: 170,
      y: 230,
      size: 14,
      font,
      color: rgb(0.7, 0.2, 0.15),
      opacity: 0.14,
      rotate: degrees(35),
    });
    // 頁尾
    const footer = `第 ${i + 1} / ${pages.length} 頁　最終版　案件 ${shortCase}　內容指紋 SHA-256：${contentHash.slice(0, 16).toUpperCase()}…`;
    page.drawLine({
      start: { x: MARGIN.left, y: 56 },
      end: { x: PAGE.width - MARGIN.right, y: 56 },
      thickness: 0.4,
      color: rgb(0.7, 0.72, 0.76),
    });
    page.drawText(footer, { x: MARGIN.left, y: 42, size: 8, font, color: rgb(0.4, 0.43, 0.48) });
  });
}

type FinalPdfInput = {
  markdown: string;
  title: string;
  caseId: string;
  contentHash: string;
};

/** 排版 → 每頁浮水印與頁尾。還沒簽章。 */
async function layoutFinalPdf(input: FinalPdfInput) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(await readFile(FONT_PATH), { subset: true });
  doc.setTitle(input.title);
  doc.setCreator("Aequitas");
  doc.setProducer("Aequitas");
  doc.setSubject(`最終版・內容指紋 SHA-256 ${input.contentHash}`);

  const layout = new Layout(doc, font);
  layoutMarkdown(layout, input.markdown);
  stampPages(layout.pages, font, input.caseId, input.contentHash);
  return doc;
}

/** ③ 預覽用：跟最終版一模一樣的排版、浮水印、頁尾，只差數位簽章（定稿時才簽）。 */
export async function buildPreviewPdf(input: FinalPdfInput): Promise<Uint8Array> {
  const doc = await layoutFinalPdf(input);
  return doc.save();
}

/** 產生最終版 PDF：排版 → 每頁浮水印 → 數位簽章。回傳簽好的 PDF。 */
export async function buildSignedFinalPdf(input: FinalPdfInput): Promise<Buffer> {
  const doc = await layoutFinalPdf(input);
  pdflibAddPlaceholder({
    pdfDoc: doc,
    reason: "Aequitas 最終版定稿",
    contactInfo: "aequitas-demo",
    name: "Aequitas Demo Signer",
    location: "Taiwan",
  });
  const unsigned = Buffer.from(await doc.save({ useObjectStreams: false }));
  const signer = new P12Signer(await getSigningP12(), { passphrase: CERT_PASSPHRASE });
  return signpdf.sign(unsigned, signer);
}
