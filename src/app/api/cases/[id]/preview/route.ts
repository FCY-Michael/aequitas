import type { NextRequest } from "next/server";
import { getPreview, renderPreviewPage } from "@/lib/pdf-preview";

/**
 * ③ 預覽。
 * - ?version=<id>：回傳 { pages, contentHash, signed }
 * - ?version=<id>&page=<n>：回傳第 n 頁的 PNG 圖
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/cases/[id]/preview">) {
  const { id } = await ctx.params;
  const params = request.nextUrl.searchParams;
  const versionId = params.get("version") ?? "";

  const preview = await getPreview(id, versionId);
  if (!preview) return new Response("找不到這個版本，或它不是我方版本。", { status: 404 });

  const page = Number(params.get("page"));
  if (!page) {
    return Response.json({ pages: preview.pages, contentHash: preview.contentHash, signed: preview.signed });
  }
  if (!Number.isInteger(page) || page < 1 || page > preview.pages) {
    return new Response("頁碼不對。", { status: 400 });
  }
  const png = await renderPreviewPage(preview, page);
  return new Response(new Uint8Array(png), {
    headers: { "Content-Type": "image/png", "Cache-Control": "no-store" },
  });
}
