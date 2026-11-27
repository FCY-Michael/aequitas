import "server-only";
import { OpenRouter, serverTool, type ModelResult } from "@openrouter/agent";

export const MODEL = process.env.AEQUITAS_MODEL || "z-ai/glm-5.2";

let cachedClient: OpenRouter | null = null;

/** 沒設定 API key 時回傳 null，讓 API 回一個看得懂的錯誤。 */
export function getClient(): OpenRouter | null {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;
  cachedClient ??= new OpenRouter({ apiKey });
  return cachedClient;
}

/** OpenRouter 伺服器端搜尋：模型在一次請求內自己決定查幾次。 */
export function webSearchTool(maxUses: number) {
  return serverTool({
    type: "openrouter:web_search",
    parameters: { maxUses, maxResults: 5 },
  });
}

export const MISSING_KEY_MESSAGE =
  "還沒設定 OPENROUTER_API_KEY。請把 .env.example 複製成 .env.local，填入 key 後重新啟動。";

export function missingKeyResponse() {
  return new Response(MISSING_KEY_MESSAGE, { status: 500 });
}

/** 把模型的文字串流直接轉成 HTTP 串流回應。 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function streamTextResponse(result: ModelResult<any, any>) {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const delta of result.getTextStream()) {
          controller.enqueue(encoder.encode(delta));
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        controller.enqueue(encoder.encode(`\n\n[AI 錯誤] ${message}`));
      }
      controller.close();
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
