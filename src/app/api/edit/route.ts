import { callModel } from "@openrouter/agent";
import { getClient, MODEL, missingKeyResponse, streamTextResponse, webSearchTool } from "@/lib/ai";
import { EDIT_INSTRUCTIONS } from "@/lib/prompts";

/** 欄位和 Milkdown AI 功能的 AIPromptContext 一樣。 */
type EditRequest = {
  document?: string;
  selection?: string;
  instruction?: string;
};

export async function POST(request: Request) {
  const client = getClient();
  if (!client) return missingKeyResponse();

  const body = (await request.json()) as EditRequest;
  const instruction = body.instruction?.trim();
  if (!instruction) {
    return new Response("請寫修改要求。", { status: 400 });
  }

  const input = [
    "【合約全文】",
    body.document ?? "",
    "",
    "【框選的段落】",
    body.selection?.trim() || "（沒有框選，請在游標位置寫出新內容）",
    "",
    "【修改要求】",
    instruction,
  ].join("\n");

  const result = callModel(client, {
    model: MODEL,
    instructions: EDIT_INSTRUCTIONS,
    input,
    tools: [webSearchTool(3)] as const,
    signal: request.signal,
  });

  return streamTextResponse(result);
}
