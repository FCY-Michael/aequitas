import type { NextRequest } from "next/server";
import { getCase } from "@/lib/cases";
import { markdownToDocx } from "@/lib/docx-export";

/** 把我方的某個版本下載成 Word 檔，傳給對方。 */
export async function GET(
  _request: NextRequest,
  ctx: RouteContext<"/api/cases/[id]/versions/[versionId]/docx">,
) {
  const { id, versionId } = await ctx.params;
  const c = await getCase(id);
  const version = c?.versions.find((v) => v.id === versionId);
  if (!c || !version) return new Response("找不到這個版本。", { status: 404 });
  if (!version.markdown || version.source !== "mine") return new Response("對方回傳的版本不能匯出成 Word。", { status: 400 });

  const bytes = await markdownToDocx(version.markdown, c.title);
  const fileName = `${c.title}_v${version.number}.docx`;
  return new Response(bytes.buffer as ArrayBuffer, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="contract_v${version.number}.docx"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}
