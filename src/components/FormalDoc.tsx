"use client";

import type { ReactNode } from "react";
import type { RedlineData } from "@/lib/compare";
import { blockLines, type Block } from "@/lib/doc-blocks";

/**
 * 用正式文件格式顯示合約（排版規則跟 Word、PDF 一樣），並在上面標出修改：
 * 紅色刪除線是原稿被刪掉的字，綠色是新加的字。
 */
/**
 * inserted：比對版純文字裡，每個字是不是新加的（值是第幾處修改，-1 代表沒改）
 * deletedAt：在比對版的某個位置前面，原稿被刪掉的字
 */
export type Redline = RedlineData;

type Props = { blocks: Block[]; redline?: Redline };

/** 先算好每個區塊的每一行，在純文字裡從第幾個字開始（行和行之間有一個換行字元）。 */
function lineStarts(blocks: Block[]) {
  let offset = 0;
  return blocks.map((block) =>
    blockLines(block).map((line) => {
      const start = offset;
      offset += line.length + 1;
      return start;
    }),
  );
}

export default function FormalDoc({ blocks, redline }: Props) {
  const starts = lineStarts(blocks);
  const firstMark = new Set<number>();

  /** 畫出純文字 [start, end) 這段，含修改標記。withEnd：要不要把剛好在 end 的刪除也畫出來（行尾）。 */
  function segment(text: string, start: number, withEnd: boolean): ReactNode[] {
    const out: ReactNode[] = [];
    const end = start + text.length;
    // 每一小塊用流水號當 key：同一段文字可能被刪除標記切成好幾塊，用位置當 key 會重複
    let k = 0;
    const dels = (pos: number) =>
      (redline?.deletedAt.get(pos) ?? []).forEach((d) => {
        const id = firstMark.has(d.change) ? undefined : `chg-${d.change}`;
        firstMark.add(d.change);
        out.push(<del key={k++} id={id}>{d.text.replace(/\n/g, "／")}</del>);
      });

    let run = "";
    let runChange = -1;
    const flush = () => {
      if (!run) return;
      if (runChange >= 0) {
        const id = firstMark.has(runChange) ? undefined : `chg-${runChange}`;
        firstMark.add(runChange);
        out.push(<ins key={k++} id={id}>{run}</ins>);
      } else {
        out.push(<span key={k++}>{run}</span>);
      }
      run = "";
    };

    for (let pos = start; pos < end; pos++) {
      if (redline?.deletedAt.has(pos)) {
        flush();
        dels(pos);
      }
      const change = redline ? redline.inserted[pos] : -1;
      if (change !== runChange) {
        flush();
        runChange = change;
      }
      run += text[pos - start];
    }
    flush();
    if (withEnd && redline?.deletedAt.has(end)) dels(end);
    return out;
  }

  return (
    <article className="formal-doc">
      {blocks.map((block, bi) => {
        const lines = blockLines(block);
        switch (block.type) {
          case "title":
          case "heading":
          case "para": {
            if (!lines.length) return null;
            const content = segment(lines[0], starts[bi][0], true);
            if (block.type === "title") return <h1 key={bi}>{content}</h1>;
            if (block.type === "heading") return <h2 key={bi}>{content}</h2>;
            return <p key={bi}>{content}</p>;
          }
          case "item": {
            if (!lines.length) return null;
            const line = lines[0];
            const start = starts[bi][0];
            const markerLen = Math.min(block.marker.length, line.length);
            return (
              <div key={bi} className="fd-item" style={{ marginLeft: `${block.depth * 14}pt` }}>
                <span className="fd-marker">{segment(line.slice(0, markerLen), start, false)}</span>
                <span>{segment(line.slice(markerLen), start + markerLen, true)}</span>
              </div>
            );
          }
          case "table": {
            const cols = Math.max(...block.rows.map((r) => r.length));
            // 有字的格子依序對到 starts[bi]（空格子在純文字裡不占行）
            const cellStart = new Map<string, number>();
            let k = 0;
            block.rows.forEach((row, ri) =>
              row.forEach((cell, ci) => {
                if (cell) cellStart.set(`${ri}:${ci}`, starts[bi][k++]);
              }),
            );
            return (
              <table key={bi}>
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr key={ri}>
                      {Array.from({ length: cols }, (_, ci) => {
                        const cell = row[ci] ?? "";
                        const Tag = ri === 0 ? "th" : "td";
                        if (!cell) return <Tag key={ci} />;
                        return <Tag key={ci}>{segment(cell, cellStart.get(`${ri}:${ci}`)!, true)}</Tag>;
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            );
          }
        }
      })}
    </article>
  );
}
