"use client";

import { useState } from "react";
import type { LawRef } from "@/lib/case-types";

const PREVIEW = 10;

/**
 * 法條參考：收起來時只顯示條號和條文前 10 字，點開才顯示全文，
 * 全文裡跟建議最相關的一句用高光標出來。
 */
export default function LawRefChip({ law }: { law: LawRef }) {
  const [open, setOpen] = useState(false);
  const text = law.text.trim();
  const preview = text ? (text.length > PREVIEW ? `${text.slice(0, PREVIEW)}…` : text) : "";

  // 關鍵句要跟條文一字不差才標得出來
  const at = law.keyPhrase ? text.indexOf(law.keyPhrase) : -1;

  return (
    <div className={`law-ref${open ? " open" : ""}`}>
      <button className="law-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="law-name">{law.name}</span>
        {!open && preview && <span className="law-preview">{preview}</span>}
        <span className="fold-icon" aria-hidden="true">{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <p className="law-text">
          {!text ? (
            <em>沒有查到條文全文，請到全國法規資料庫查詢。</em>
          ) : at < 0 ? (
            text
          ) : (
            <>
              {text.slice(0, at)}
              <mark>{law.keyPhrase}</mark>
              {text.slice(at + law.keyPhrase.length)}
            </>
          )}
        </p>
      )}
    </div>
  );
}
