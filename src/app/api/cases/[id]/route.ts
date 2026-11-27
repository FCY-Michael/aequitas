import type { NextRequest } from "next/server";
import { getCase } from "@/lib/cases";

export async function GET(_request: NextRequest, ctx: RouteContext<"/api/cases/[id]">) {
  const { id } = await ctx.params;
  const c = await getCase(id);
  if (!c) return new Response("找不到這個案件。", { status: 404 });
  return Response.json(c);
}
