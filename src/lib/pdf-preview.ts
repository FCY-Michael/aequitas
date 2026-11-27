import "server-only";
import { getCase, readFinalPdf, sha256 } from "./cases";
import { buildPreviewPdf } from "./pdf-final";

/**
 * ③ 定稿頁的預覽。
 * - 已經定稿的那一版：直接用簽好章的最終版 PDF。
 * - 其他版本：用同樣的排版產生一份沒簽章的 PDF。
 * 產生過的放在記憶體裡，翻頁時不用重做。
 */
type Preview = { pdf: Uint8Array; pages: number; contentHash: string; signed: boolean };
const cache = new Map<string, Preview>();

async function countPages(pdf: Uint8Array) {
  const { getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(pdf.slice());
  return doc.numPages;
}

export async function getPreview(caseId: string, versionId: string): Promise<Preview | null> {
  const c = await getCase(caseId);
  const version = c?.versions.find((v) => v.id === versionId);
  if (!c || !version?.markdown || version.source !== "mine") return null;

  const signed = c.final?.versionId === versionId;
  const key = `${caseId}:${versionId}:${signed ? c.final!.fileHash : "draft"}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const contentHash = sha256(version.plain);
  const pdf = signed
    ? new Uint8Array((await readFinalPdf(caseId)) ?? [])
    : await buildPreviewPdf({ markdown: version.markdown, title: c.title, caseId, contentHash });
  if (pdf.length === 0) return null;

  const preview: Preview = { pdf, pages: await countPages(pdf), contentHash, signed };
  if (cache.size > 30) cache.clear();
  cache.set(key, preview);
  return preview;
}

export async function renderPreviewPage(preview: Preview, page: number): Promise<Uint8Array> {
  const { renderPageAsImage } = await import("unpdf");
  return renderPageAsImage(preview.pdf.slice(), page, {
    canvasImport: () => import("@napi-rs/canvas"),
    scale: 1.5,
  });
}
