import { callModel } from "@openrouter/agent";
import { getClient, MODEL, missingKeyResponse, streamTextResponse, webSearchTool } from "@/lib/ai";
import { DRAFT_INSTRUCTIONS } from "@/lib/prompts";

type DraftRequest = {
  contractType?: string;
  partyA?: string;
  partyB?: string;
  terms?: string;
};

export async function POST(request: Request) {
  const client = getClient();
  if (!client) return missingKeyResponse();

  const body = (await request.json()) as DraftRequest;
  const contractType = body.contractType?.trim();
  if (!contractType) {
    return new Response("請填寫合約類型。", { status: 400 });
  }

  const input = [
    `合約類型：${contractType}`,
    `甲方（委託方）：${body.partyA?.trim() || "＿＿＿＿"}`,
    `乙方（受託方）：${body.partyB?.trim() || "＿＿＿＿"}`,
    `重點條件：${body.terms?.trim() || "（使用者沒有提供，請用此類合約的常見公平條款）"}`,
  ].join("\n");

  const result = callModel(client, {
    model: MODEL,
    instructions: DRAFT_INSTRUCTIONS,
    input,
    tools: [webSearchTool(4)] as const,
    signal: request.signal,
  });

  return streamTextResponse(result);
}
