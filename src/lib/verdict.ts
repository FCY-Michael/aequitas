import type { AdvantageVerdict, ContractCase } from "./case-types";

export const SHORT_VERDICT = { partyA: "甲方較有優勢", partyB: "乙方較有優勢", balanced: "雙方平衡" } as const;
export const DEGREE_LABEL = { slight: "些微", clear: "明顯", strong: "強烈" } as const;

export type VersionVerdict = {
  verdict: AdvantageVerdict;
  /** 紅字顯示用的簡化結論 */
  text: string;
  /** 滑鼠移上去看到的完整結論 */
  detail: string;
};

/**
 * 某一版的整體優勢評估。
 * 每一版都要跟同一個基準比，才比得出哪一版最平衡，所以優先用「跟 v1（AI 公平初稿）比」的分析；
 * 沒有的話，才用以這一版當比對版、最新的那一份。
 */
export function verdictFor(c: ContractCase, versionId: string): VersionVerdict | null {
  const firstId = c.versions[0]?.id;
  const candidates = Object.values(c.analyses ?? {})
    .filter((a) => a.targetId === versionId && a.advice.verdict)
    .sort((x, y) => y.createdAt.localeCompare(x.createdAt));
  const found = candidates.find((a) => a.baseId === firstId) ?? candidates[0];
  const verdict = found?.advice.verdict;
  if (!found || !verdict) return null;
  const baseNumber = c.versions.find((v) => v.id === found.baseId)?.number;
  return { verdict, text: SHORT_VERDICT[verdict.favored], detail: `${verdict.headline}（和 v${baseNumber} 比較）` };
}

/** 平衡程度：0 最平衡。雙方平衡 = 0，偏一方時看偏多少。 */
export function imbalance(v: AdvantageVerdict) {
  if (v.favored === "balanced") return 0;
  return { slight: 1, clear: 2, strong: 3 }[v.degree];
}

/**
 * 所有有評估的版本裡，雙方優勢最平衡的那一版；一樣平衡時選比較新的。
 * 比較基準 v1 也算候選：其他版本的評估都是「跟 v1 比偏多少」，所以 v1 本身偏差是 0。
 * 只有跟 v1 比也是「雙方平衡」的新版本，才會取代 v1。
 */
export function mostBalanced(c: ContractCase) {
  let best: { versionId: string; number: number; note: string; v: VersionVerdict } | null = null;
  const first = c.versions[0];
  if (first && c.versions.some((ver) => verdictFor(c, ver.id))) {
    best = {
      versionId: first.id,
      number: first.number,
      note: first.note,
      v: {
        verdict: { favored: "balanced", headline: "比較基準", degree: "slight" },
        text: "比較基準（其他版本都比它更偏向一方）",
        detail: "其他版本的優勢評估都是跟這一版比較",
      },
    };
  }
  for (const version of c.versions) {
    const v = verdictFor(c, version.id);
    if (!v) continue;
    if (!best || imbalance(v.verdict) <= imbalance(best.v.verdict)) {
      best = { versionId: version.id, number: version.number, note: version.note, v };
    }
  }
  return best;
}
