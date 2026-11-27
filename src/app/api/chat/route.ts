import { callModel, fromChatMessages } from "@openrouter/agent";
import { getClient, MODEL, missingKeyResponse, streamTextResponse, webSearchTool } from "@/lib/ai";
import { CHAT_INSTRUCTIONS } from "@/lib/prompts";

type ChatMessage = { role: "user" | "assistant"; content: string };
type ChatRequest = { document?: string; messages?: ChatMessage[] };

export async function POST(request: Request) {
  const client = getClient();
  if (!client) return missingKeyResponse();

  const body = (await request.json()) as ChatRequest;
  const messages = (body.messages ?? []).filter((m) => m.content.trim());
  if (messages.length === 0) {
    return new Response("請輸入問題。", { status: 400 });
  }

  const instructions = `${CHAT_INSTRUCTIONS}\n\n【使用者目前的合約全文】\n${body.document || "（目前還沒有合約內容）"}`;

  const result = callModel(client, {
    model: MODEL,
    instructions,
    input: fromChatMessages(messages),
    tools: [webSearchTool(3)] as const,
    signal: request.signal,
  });

  return streamTextResponse(result);
}
