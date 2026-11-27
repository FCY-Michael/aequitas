/** 版本是誰的：我方存的草稿，或對方回傳的檔案。 */
export type VersionSource = "mine" | "counterparty";

export type CaseVersion = {
  id: string;
  /** 顯示用編號：v1、v2… */
  number: number;
  source: VersionSource;
  note: string;
  createdAt: string;
  /** 只有我方版本有 Markdown。 */
  markdown?: string;
  /** 對方上傳時的原始檔名。 */
  fileName?: string;
  /** 比對用的純文字（兩種版本都有）。 */
  plain: string;
};

/** ③ 定稿紀錄：驗證回簽文件時拿這些指紋來比。 */
export type FinalRecord = {
  versionId: string;
  versionNumber: number;
  createdAt: string;
  /** 合約內文（比對用純文字）的 SHA-256，印在浮水印和頁尾。 */
  contentHash: string;
  /** 簽好的 PDF 整份檔案的 SHA-256。 */
  fileHash: string;
  fileSize: number;
  fileName: string;
};

/** ④ 回簽驗證的結論。 */
export type Verdict = "identical" | "passed" | "review" | "modified";

export type VerifyCheck = {
  key: "whole" | "prefix" | "signature" | "text";
  label: string;
  status: "pass" | "warn" | "fail" | "info";
  detail: string;
};

export type VerifyChange = {
  clause: string;
  removed: string;
  added: string;
  /** 修改處前後幾個字，讓使用者看得出改的是哪裡。 */
  before?: string;
  after?: string;
};

export type Verification = {
  id: string;
  createdAt: string;
  fileName: string;
  fileHash: string;
  fileSize: number;
  /** 驗證時對照的最終版。 */
  finalVersionNumber: number;
  finalFileHash: string;
  verdict: Verdict;
  summary: string;
  checks: VerifyCheck[];
  changes: VerifyChange[];
};

/** ② 每一處修改的 AI 分析。 */
export type ChangeAnalysis = {
  index: number;
  /** 一句話說明改了什麼 */
  summary: string;
  /** 對甲方的利弊 */
  forPartyA: string;
  /** 對乙方的利弊 */
  forPartyB: string;
  /** 修改後在法律上的效力（有效、可能無效、可被法院酌減…） */
  legalEffect: string;
  /** 這個條款規範的範圍（管到哪些事、哪些情況） */
  scope: string;
  laws: string[];
  risk: "low" | "medium" | "high";
};

export type Favored = "partyA" | "partyB" | "balanced";

/** 整體對雙方的優勢評估：一句話結論。 */
export type AdvantageVerdict = {
  favored: Favored;
  /** 例如「明顯偏向甲方（山嵐食品）」 */
  headline: string;
  degree: "slight" | "clear" | "strong";
};

/** 哪幾處修改、從哪個面向讓某一方取得優勢。changes 是畫面上的修改編號（從 0 開始）。 */
export type AdvantageDetail = {
  aspect: string;
  changes: number[];
  favored: Favored;
  detail: string;
};

/** 相關法條：text 是條文全文，keyPhrase 是 text 裡要高光的關鍵句。 */
export type LawRef = { name: string; text: string; keyPhrase: string };

/** 一條建議：對應哪幾處修改、建議怎麼做、理由、相關法條。changes 從 0 開始。 */
export type Recommendation = {
  title: string;
  changes: number[];
  action: "accept" | "compromise" | "reject" | "add";
  detail: string;
  laws: LawRef[];
};

/** ② 整份文件的法律建議（原稿全文 vs 修改後全文）。 */
export type LegalAdvice = {
  /** 舊的分析沒有這兩項，重新分析才會有 */
  verdict?: AdvantageVerdict;
  advantages?: AdvantageDetail[];
  summary: string;
  differences: string[];
  forPartyA: string;
  forPartyB: string;
  /** 新格式是 Recommendation[]；舊的分析是一句一句的字串 */
  recommendations: Recommendation[] | string[];
  laws: string[];
};

export type PairAnalysis = {
  baseId: string;
  targetId: string;
  createdAt: string;
  changeCount: number;
  items: ChangeAnalysis[];
  advice: LegalAdvice;
};

export type ContractCase = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  versions: CaseVersion[];
  final?: FinalRecord;
  verifications?: Verification[];
  /** ② AI 法律分析，key 是「原本版本 id>比對版本 id」 */
  analyses?: Record<string, PairAnalysis>;
};

export type CaseSummary = Pick<ContractCase, "id" | "title" | "updatedAt"> & { versionCount: number };
