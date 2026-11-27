import type { NextRequest } from "next/server";
import { addVersion } from "@/lib/cases";
import { docxToMarkdown, plainToMarkdown } from "@/lib/docx-import";
import { markdownToPlain, normalizePlain } from "@/lib/text";

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * 新增版本，兩種送法：
 * - JSON { markdown, note }：我方從編輯器存的草稿。
 * - multipart 表單 { file, note }：對方回傳的 .docx / .md / .txt。
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/cases/[id]/versions">) {
  const { id } = await ctx.params;
  const type = request.headers.get("content-type") ?? "";

  if (type.includes("application/json")) {
    const body = (await request.json()) as { markdown?: string; note?: string };
    const markdown = body.markdown ?? "";
    if (!markdown.trim()) return new Response("合約內容是空的。", { status: 400 });
    const result = await addVersion(id, {
      source: "mine",
      note: body.note?.trim() || "我方草稿",
      markdown,
      plain: markdownToPlain(markdown),
    });
    if (!result) return new Response("找不到這個案件。", { status: 404 });
    return Response.json(result);
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return new Response("請選擇檔案。", { status: 400 });
  if (file.size > MAX_BYTES) return new Response("檔案太大，請小於 5 MB。", { status: 400 });

  // 對方的檔案也轉成 Markdown 存起來，② 才能用正式文件排版顯示。
  const name = file.name.toLowerCase();
  let markdown: string;
  if (name.endsWith(".docx")) {
    markdown = await docxToMarkdown(Buffer.from(await file.arrayBuffer()));
  } else if (name.endsWith(".md")) {
    markdown = await file.text();
  } else if (name.endsWith(".txt")) {
    markdown = plainToMarkdown(normalizePlain(await file.text()));
  } else {
    return new Response("只支援 .docx、.md、.txt 檔。", { status: 400 });
  }
  const plain = markdownToPlain(markdown);
  if (!plain) return new Response("檔案裡讀不到文字。", { status: 400 });

  const note = String(form.get("note") ?? "").trim();
  const result = await addVersion(id, {
    source: "counterparty",
    note: note || "對方回傳",
    markdown,
    plain,
    fileName: file.name,
  });
  if (!result) return new Response("找不到這個案件。", { status: 404 });
  return Response.json(result);
}
