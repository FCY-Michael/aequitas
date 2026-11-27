import type { NextRequest } from "next/server";
import { finalizeCase } from "@/lib/cases";

/** ③ 定稿：body { versionId }。 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/cases/[id]/finalize">) {
  const { id } = await ctx.params;
  const { versionId } = (await request.json()) as { versionId?: string };
  if (!versionId) return new Response("請選擇要定稿的版本。", { status: 400 });

  try {
    const result = await finalizeCase(id, versionId);
    if ("error" in result) return new Response(result.error, { status: result.status });
    return Response.json(result.contractCase);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(`產生 PDF 失敗：${message}`, { status: 500 });
  }
}
