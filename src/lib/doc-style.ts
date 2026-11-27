/**
 * 正式文件的排版規則（單位：pt）。
 * PDF 和 Word 都讀這裡；② 比對畫面的 CSS（.formal-doc）也照這些數字寫。
 * 要改格式只改這裡，三種文件就會一起變。
 */
export const DOC_STYLE = {
  font: "Noto Serif TC",
  page: { width: 595.28, height: 841.89 }, // A4
  margin: { left: 64, right: 64, top: 72, bottom: 80 },
  size: { title: 20, heading: 13.5, body: 11, table: 10 },
  lineHeight: 1.75,
  /** 每一層清單往內縮多少 */
  indentPerLevel: 14,
  /** 段落之間、標題前後的距離 */
  space: { afterTitle: 10, beforeHeading: 8, afterTable: 8 },
  colors: { ink: "1A1F29", tableBorder: "8C949F", tableHeader: "EDF0F5" },
} as const;
