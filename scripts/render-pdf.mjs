// 開發用：把 PDF 的某幾頁畫成 PNG，並印出抽出來的文字開頭。
// 用法：node scripts/render-pdf.mjs <pdf> <輸出資料夾> [頁碼...]
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractText, getDocumentProxy, renderPageAsImage } from "unpdf";

const [pdfPath, outDir, ...pageArgs] = process.argv.slice(2);
// PDF.js 會把傳進去的資料搬走，所以每次都重新讀一份。
const fresh = async () => new Uint8Array(await readFile(pdfPath));
const doc = await getDocumentProxy(await fresh());
console.log(`pages: ${doc.numPages}`);
const pages = pageArgs.length ? pageArgs.map(Number) : [1];
for (const n of pages) {
  const png = await renderPageAsImage(await fresh(), n, {
    canvasImport: () => import("@napi-rs/canvas"),
    scale: 1.3,
  });
  const file = path.join(outDir, `page-${n}.png`);
  await writeFile(file, Buffer.from(png));
  console.log(`wrote ${file}`);
}
const { text } = await extractText(await fresh(), { mergePages: true });
console.log("--- text (first 300 chars) ---");
console.log(text.slice(0, 300));
