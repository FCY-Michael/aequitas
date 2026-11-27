import type { NextRequest } from "next/server";
import { docxToMarkdown, pdfPlainToMarkdown, plainToMarkdown } from "@/lib/docx-import";
import { pdfText } from "@/lib/pdf-verify";
import { normalizePlain } from "@/lib/text";

const MAX_BYTES = 5 * 1024 * 1024;

/**
 * ① 上傳文件到編輯器：把 .docx／.md／.txt 轉成 Markdown 回傳，不存檔。
 * 使用者載入後可以框選段落請 AI 修改，改完再自己「存成 vN」。
 */
export async function POST(request: NextRequest) {
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return new Response("請選擇檔案。", { status: 400 });
  if (file.size > MAX_BYTES) return new Response("檔案太大，請小於 5 MB。", { status: 400 });

  const name = file.name.toLowerCase();
  let markdown: string;
  if (name.endsWith(".docx")) {
    markdown = await docxToMarkdown(Buffer.from(await file.arrayBuffer()));
  } else if (name.endsWith(".md")) {
    markdown = await file.text();
  } else if (name.endsWith(".txt")) {
    markdown = plainToMarkdown(normalizePlain(await file.text()));
  } else if (name.endsWith(".pdf")) {
    // 只抽得到文字；掃描成圖片的 PDF 沒有文字，會讀不到。
    markdown = pdfPlainToMarkdown(await pdfText(new Uint8Array(await file.arrayBuffer())));
  } else {
    return new Response("只支援 .docx、.pdf、.md、.txt 檔。", { status: 400 });
  }
  if (!markdown.trim()) return new Response("檔案裡沒有讀到文字。", { status: 400 });
  return Response.json({ markdown, fileName: file.name });
}
