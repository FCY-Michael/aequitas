import "server-only";
import mammoth from "mammoth";

const decode = (s: string) =>
  s
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();

/** 行內：保留粗體，其他標籤拿掉。 */
const inline = (html: string) =>
  decode(html.replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, (_m, _t, inner) => `@@B@@${inner}@@/B@@`))
    .replace(/@@B@@\s*@@\/B@@/g, "")
    .replace(/@@B@@/g, "**")
    .replace(/@@\/B@@/g, "**");

function tableToMarkdown(tableHtml: string) {
  const rows = [...tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((row) =>
    [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) =>
      // 一格裡有好幾段時合成一行；格子裡不能有「|」
      inline(cell[1].replace(/<\/p>\s*<p[^>]*>/gi, " ")).replace(/\|/g, "／").replace(/\*\*/g, ""),
    ),
  );
  if (rows.length === 0) return "";
  const cols = Math.max(...rows.map((r) => r.length));
  const line = (cells: string[]) => `| ${Array.from({ length: cols }, (_, i) => cells[i] ?? "").join(" | ")} |`;
  return [line(rows[0]), `| ${Array(cols).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
}

/**
 * 對方回傳的 Word 轉回 Markdown，讓使用者可以載入編輯器繼續改。
 * 我們匯出的 Word 條號是寫成文字的（「1. 」），轉回來剛好又是 Markdown 清單。
 */
export async function docxToMarkdown(buffer: Buffer): Promise<string> {
  const { value: html } = await mammoth.convertToHtml(
    { buffer },
    { styleMap: ["p[style-name='Title'] => h1:fresh"] },
  );

  const blocks: string[] = [];
  const re = /<(h[1-6]|p|table|ul|ol)[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const m of html.matchAll(re)) {
    const tag = m[1].toLowerCase();
    const body = m[2];
    if (tag === "table") {
      const md = tableToMarkdown(m[0]);
      if (md) blocks.push(md);
    } else if (tag === "ul" || tag === "ol") {
      const items = [...body.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((li, i) =>
        `${tag === "ol" ? `${i + 1}.` : "-"} ${inline(li[1])}`,
      );
      if (items.length) blocks.push(items.join("\n"));
    } else if (tag.startsWith("h")) {
      const text = inline(body);
      if (text) blocks.push(`${"#".repeat(Number(tag[1]))} ${text}`);
    } else {
      const text = inline(body);
      if (!text) continue;
      // 「・」開頭是我們匯出的項目符號，轉回清單；
      // 其他以 - * + # > 開頭的是普通文字，加跳脫字元，免得被誤認成清單或標題。
      if (text.startsWith("・")) blocks.push(`- ${text.slice(1)}`);
      else blocks.push(text.replace(/^([-*+#>])/, "\\$1"));
    }
  }
  return blocks.join("\n\n");
}

/** 一段新內容的開頭：條號、項目符號、「第 N 條」、「一、」、立約人欄位。 */
const BLOCK_START = /^(\d+\.\s|・|\(\d+\)|第\s*[一二三四五六七八九十百\d]+\s*條|[一二三四五六七八九十]+、|立約人$|甲方（.+）：|乙方（.+）：|(統一編號|地址|負責人|聯絡窗口)：|\|)/;
/** 句子結尾，下一行一定是新的一段。 */
const SENTENCE_END = /[。；：！？]$/;

/**
 * PDF 抽出的文字是「一行一行」的（照版面寬度斷行），句子會被切斷。
 * 這裡把斷掉的行接回去，再把「第 N 條」轉成標題、「・」轉成清單。
 */
export function pdfPlainToMarkdown(plain: string): string {
  const lines = plain.split("\n").map((l) => l.trim()).filter(Boolean);
  const paras: string[] = [];
  for (const line of lines) {
    const prev = paras.at(-1);
    // 上一行夠長（被版面斷行）、沒有句尾標點，這一行也不是新段落開頭 → 接回上一行
    if (prev && prev.length >= 25 && !SENTENCE_END.test(prev) && !BLOCK_START.test(line)) {
      paras[paras.length - 1] = prev + line;
    } else {
      paras.push(line);
    }
  }
  return paras
    .map((p, i) => {
      if (i === 0 && p.length <= 40) return `# ${p}`;
      if (/^第\s*[一二三四五六七八九十百\d]+\s*條/.test(p) && p.length <= 40) return `## ${p}`;
      if (/^[一二三四五六七八九十]+、/.test(p) && p.length <= 30) return `## ${p}`;
      if (p.startsWith("・")) return `- ${p.slice(1)}`;
      if (/^\d+\.\s/.test(p)) return p;
      return p.replace(/^([-*+#>])/, "\\$1");
    })
    .join("\n\n");
}

/** 純文字（.txt）每一行當成一段。 */
export const plainToMarkdown = (plain: string) => plain.split("\n").join("\n\n");
