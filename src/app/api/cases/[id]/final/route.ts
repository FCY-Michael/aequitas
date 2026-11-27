import type { NextRequest } from "next/server";
import { getCase, readFinalPdf } from "@/lib/cases";

/** 下載簽好章的最終版 PDF。網址加 ?view=1 就在瀏覽器裡直接開啟。 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/cases/[id]/final">) {
  const inline = request.nextUrl.searchParams.has("view");
  const { id } = await ctx.params;
  const c = await getCase(id);
  const pdf = await readFinalPdf(id);
  if (!c?.final || !pdf) return new Response("這個案件還沒有定稿。", { status: 404 });

  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="contract_final_v${c.final.versionNumber}.pdf"; filename*=UTF-8''${encodeURIComponent(c.final.fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}
