import type { NextRequest } from "next/server";
import { callModel, stepCountIs, tool } from "@openrouter/agent";
import { z } from "zod";
import { getClient, MODEL, missingKeyResponse, webSearchTool } from "@/lib/ai";
import type { PairAnalysis } from "@/lib/case-types";
import { getCase, saveAnalysis } from "@/lib/cases";
import { blocksOf, compareBlocks } from "@/lib/compare";
import { ANALYZE_INSTRUCTIONS } from "@/lib/prompts";

const itemSchema = z.object({
  index: z.number().int().describe("修改編號，從 1 開始"),
  summary: z.string(),
  forPartyA: z.string(),
  forPartyB: z.string(),
  legalEffect: z.string(),
  scope: z.string(),
  laws: z.array(z.string()),
  risk: z.enum(["low", "medium", "high"]),
});

const analysisSchema = z.object({
  items: z.array(itemSchema),
  advice: z.object({
    verdict: z.object({
      favored: z.enum(["partyA", "partyB", "balanced"]),
      headline: z.string().describe("一句話結論，例如「明顯偏向甲方（山嵐食品）」"),
      degree: z.enum(["slight", "clear", "strong"]),
    }),
    advantages: z.array(
      z.object({
        aspect: z.string().describe("面向，例如「付款期限」「款項比例」「違約責任」"),
        changes: z.array(z.number().int()).describe("屬於這個面向的修改編號，從 1 開始"),
        favored: z.enum(["partyA", "partyB", "balanced"]),
        detail: z.string(),
      }),
    ),
    summary: z.string(),
    differences: z.array(z.string()),
    forPartyA: z.string(),
    forPartyB: z.string(),
    recommendations: z.array(
      z.object({
        title: z.string().describe("短標題，例如「第 1 處 違約金 2,000 元／日」"),
        changes: z.array(z.number().int()).default([]).describe("這條建議對應的修改編號，從 1 開始；整體建議可以是空陣列"),
        action: z.enum(["accept", "compromise", "reject", "add"]).describe("可接受／建議折衷／建議退回／建議新增條款"),
        detail: z.string(),
        laws: z
          .array(
            z.object({
              name: z.string().describe("例如「民法第 252 條」"),
              text: z.string().default("").describe("條文全文，逐字引用；查不到就給空字串"),
              keyPhrase: z.string().default("").describe("text 裡最關鍵的一句，必須和 text 一字不差"),
            }),
          )
          .default([]),
      }),
    ),
    laws: z.array(z.string()),
  }),
});

/**
 * ② AI 法律分析：body { baseId, targetId }。
 * 每處修改的利弊、法律效力、規範範圍，加上整份文件的法律建議。結果存進案件，下次直接讀。
 */
export async function POST(request: NextRequest, ctx: RouteContext<"/api/cases/[id]/analyze">) {
  const client = getClient();
  if (!client) return missingKeyResponse();

  const { id } = await ctx.params;
  const { baseId, targetId } = (await request.json()) as { baseId?: string; targetId?: string };
  const c = await getCase(id);
  const base = c?.versions.find((v) => v.id === baseId);
  const target = c?.versions.find((v) => v.id === targetId);
  if (!c || !base || !target || base.id === target.id) return new Response("請選兩個不同的版本。", { status: 400 });

  const diff = compareBlocks(blocksOf(base), blocksOf(target));
  if (diff.changes.length === 0) return new Response("兩個版本一字不差，不需要分析。", { status: 400 });

  const changeList = diff.changes
    .map(
      (ch) =>
        `【第 ${ch.index + 1} 處】${ch.clause}\n前後文：…${ch.before}〔原稿：${ch.removed || "（無）"}｜修改後：${ch.added || "（刪除）"}〕${ch.after}…`,
    )
    .join("\n\n");
  const input = [
    `【原稿全文】v${base.number}（${base.source === "mine" ? "我方" : "對方"}・${base.note}）`,
    diff.base,
    "",
    `【修改後全文】v${target.number}（${target.source === "mine" ? "我方" : "對方"}・${target.note}）`,
    diff.target,
    "",
    `【系統比對出的修改，共 ${diff.changes.length} 處】`,
    changeList,
  ].join("\n");

  // 模型呼叫 submit_analysis 時把結果接下來
  let submitted: z.infer<typeof analysisSchema> | null = null;
  const submit = tool({
    name: "submit_analysis",
    description: "交出每處修改的分析和整份文件的法律建議。分析完一定要呼叫一次。",
    inputSchema: analysisSchema,
    execute: async (value) => {
      submitted = value;
      return { ok: true };
    },
  });

  // 格式不對時，SDK 會把錯誤回給 AI 讓它重交；這裡記下最後一次的錯誤，真的失敗時告訴使用者原因。
  let lastToolError = "";
  try {
    const result = callModel(client, {
      model: MODEL,
      instructions: ANALYZE_INSTRUCTIONS,
      input,
      tools: [webSearchTool(4), submit] as const,
      // 收到合格的結果才停；AI 交了格式不對的結果時，讓它看錯誤訊息再交一次
      stopWhen: [() => submitted !== null, stepCountIs(6)],
      allowFinalResponse: false,
      signal: request.signal,
      hooks: {
        PostToolUseFailure: [{ handler: (payload) => void (lastToolError = JSON.stringify(payload).slice(0, 300)) }],
      },
    });
    await result.getResponse();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return new Response(`AI 分析失敗：${message}`, { status: 502 });
  }

  const value = submitted as z.infer<typeof analysisSchema> | null;
  if (!value) {
    console.error("[analyze] no valid submit_analysis", lastToolError);
    return new Response(`AI 沒有交出合格的分析結果，請再試一次。${lastToolError ? `（原因：${lastToolError}）` : ""}`, { status: 502 });
  }

  const analysis: PairAnalysis = {
    baseId: base.id,
    targetId: target.id,
    createdAt: new Date().toISOString(),
    changeCount: diff.changes.length,
    // 模型的編號從 1 開始，畫面的從 0 開始
    items: value.items
      .filter((item) => item.index >= 1 && item.index <= diff.changes.length)
      .map((item) => ({ ...item, index: item.index - 1 })),
    advice: {
      ...value.advice,
      advantages: value.advice.advantages.map((adv) => ({
        ...adv,
        changes: adv.changes.filter((n) => n >= 1 && n <= diff.changes.length).map((n) => n - 1),
      })),
      recommendations: value.advice.recommendations.map((rec) => ({
        ...rec,
        changes: rec.changes.filter((n) => n >= 1 && n <= diff.changes.length).map((n) => n - 1),
      })),
    },
  };
  const updated = await saveAnalysis(id, analysis);
  return Response.json({ analysis, contractCase: updated });
}
