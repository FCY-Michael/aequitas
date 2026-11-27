import type { NextRequest } from "next/server";
import { verifyReturned } from "@/lib/cases";

const MAX_BYTES = 20 * 1024 * 1024;

/** ④ 回簽驗證：multipart 表單 { file }，只收 PDF。 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/cases/[id]/verify">) {
  const { id } = await ctx.params;
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return new Response("請選擇對方回簽的 PDF。", { status: 400 });
  if (file.size > MAX_BYTES) return new Response("檔案太大，請小於 20 MB。", { status: 400 });

  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") {
    return new Response("這不是 PDF 檔。回簽驗證只收 PDF。", { status: 400 });
  }

  try {
    const result = await verifyReturned(id, file.name, bytes);
    if ("error" in result) return new Response(result.error, { status: result.status });
    return Response.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(`驗證失敗：${message}`, { status: 500 });
  }
}
