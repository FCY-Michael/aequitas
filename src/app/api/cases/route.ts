import { connection } from "next/server";
import { createCase, listCases } from "@/lib/cases";

export async function GET() {
  await connection();
  return Response.json(await listCases());
}

export async function POST(request: Request) {
  const body = (await request.json()) as { title?: string };
  const title = body.title?.trim();
  if (!title) return new Response("請輸入案件名稱。", { status: 400 });
  return Response.json(await createCase(title.slice(0, 80)));
}
