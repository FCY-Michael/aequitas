# Aequitas

AI 公平合約起草平台（web demo）。

名稱來自拉丁文 *aequitas*，意思是「公平、公正」。

## 功能

1. **起草與 AI 協作**：AI 先起草一份對雙方公平的商業合約。使用者可以框選段落加入對話，讓 AI 逐字修改，或調成有利或不利。
2. **版本往來與逐字比對**：建立案件、下載草稿。對方回傳的版本上傳回同一案件，逐字比對差異。
3. **定稿保護**：加浮水印和認證簽章，存下 SHA-256 指紋。
4. **回簽驗證**：檢查對方回簽的文件有沒有被改過。

## 技術選型

| 項目 | 選用 |
|---|---|
| 網頁框架 | Next.js |
| AI 框架 | `@openrouter/agent`（beta） |
| 法律查詢 | `openrouter:web_search`（beta） |
| 模型 | GLM 5.2（走 OpenRouter） |
| 編輯器 | Milkdown + Crepe（`@milkdown/react`、`@milkdown/crepe`） |
| 逐字比對 | `diff-match-patch`（字元級） |
| 定稿保護 | `pdf-lib`、`@signpdf/signpdf` 或 Documenso libpdf、Node `crypto`（套件待驗證） |

## 啟動

1. 把 `.env.example` 複製成 `.env.local`，填入你的 `OPENROUTER_API_KEY`。
2. 安裝套件：`npm install`
3. 啟動：`npm run dev`，打開 http://localhost:3000

## 目前進度

- [x] ① 起草公平初稿（`/api/draft`，會用 web search 查法條）
- [x] ① 框選 → 加入對話 → AI 只改那一段，並顯示接受／退回（`/api/edit`，用 Milkdown 內建的 AI 功能）
- [x] ① 右側問答（`/api/chat`）
- [x] ② 案件群組、存版本、下載 Word、上傳對方版本（.docx / .md / .txt）、逐字比對與修改清單
- [x] ② AI 法律分析：每處修改對甲乙方的利弊、法律效力、規範範圍、相關法條、風險；下方「法律建議」比較原件與修改後全文。右欄兩個功能欄都能收合。分析結果存在案件裡（`/api/cases/[id]/analyze`）
- [x] ③ 定稿保護：最終版 PDF（思源宋體排版、每頁浮水印與頁尾指紋）＋數位簽章（demo 自簽憑證），存下內容指紋與檔案指紋
- [x] ④ 回簽驗證：上傳對方回簽的 PDF，檢查整份指紋、原版段落指紋、Aequitas 數位簽章、內文逐字比對，給出結論並保留每次驗證紀錄

## 程式結構

- `src/lib/ai.ts`：OpenRouter client、web search 工具、串流回應
- `src/lib/prompts.ts`：三個 API 的系統提示
- `src/app/api/{draft,edit,chat}/route.ts`：三個 API
- `src/components/ContractEditor.tsx`：Milkdown 編輯器、「加入對話」按鈕、AI 修改
- `src/components/Workspace.tsx`：整個畫面（兩個分頁：① 起草、② 比對）
- `src/components/CasePanel.tsx`：起草頁的「案件」區塊（建立案件、存版本、下載 Word）
- `src/components/CompareView.tsx`：② 版本比對頁（字元級比對、修改清單）
- `src/lib/cases.ts`：案件存在 `data/cases/*.json`（demo 用，之後可換資料庫）
- `src/lib/text.ts`：Markdown 和 Word 都轉成同一種純文字再比對
- `src/lib/docx-export.ts`：Markdown 轉 Word（條號寫成文字，比對才對得上）
- `src/app/api/cases/...`：案件、版本、Word 下載、定稿、最終版 PDF 的 API
- `src/lib/pdf-final.ts`：Markdown 排版成 PDF、浮水印、數位簽章
- `src/lib/signing-cert.ts`：demo 自簽憑證，第一次定稿時產生在 `data/keys/`
- `src/components/FinalizePanel.tsx`：③ 定稿頁（PDF 逐頁預覽、定稿按鈕）
- `src/lib/pdf-verify.ts`：④ 回簽驗證的三層檢查
- `src/components/VerifyView.tsx`：④ 回簽驗證頁
- `scripts/render-pdf.mjs`：開發用，把 PDF 頁面畫成 PNG 檢查排版

### 正式文件格式（②、Word、③ 一致）

- `src/lib/doc-blocks.ts`：Markdown 先轉成「正式文件結構」（標題、條標題、條號項目、段落、表格）。比對用的純文字也從這裡產生。
- `src/lib/doc-style.ts`：排版數字（字型、字級、行距、邊界、表格顏色）。PDF 和 Word 都讀這裡，② 的 CSS（`.formal-doc`）照同樣的數字寫。要改格式只改這裡和 CSS。
- `src/components/FormalDoc.tsx`：② 用正式文件格式顯示比對版，紅色刪除、綠色新增直接標在上面。
- 對方上傳的 Word 會轉回 Markdown（`src/lib/docx-import.ts`），所以對方版本也能用正式格式顯示。

### PDF 字型

預設用 `C:\Windows\Fonts\NotoSerifTC-VF.ttf`（思源宋體）。換電腦或上線時，在 `.env` 加 `AEQUITAS_PDF_FONT=字型檔路徑`。
不要用標楷體 `kaiu.ttf`：它靠 TrueType 微調指令拼筆畫，很多 PDF 閱讀器顯示會亂掉。

## 授權

本專案採用 [PolyForm Noncommercial License 1.0.0](LICENSE.md)。

- **非商業用途免費**：個人學習、研究、教學、比賽評審、非營利組織都可以免費使用、修改。
- **商業用途需要另外購買授權**：公司或任何營利用途，請先透過 GitHub（https://github.com/FCY-Michael）聯繫作者。
- PDF 字型 `fonts/NotoSerifTC-VF.ttf`（思源宋體）採用 SIL Open Font License，不受上面的限制。

## 規劃文件

- 用例圖與情境：https://claude.ai/artifact/TXT7eYz2DA5qYc63LD3Awj
- 技術選型：https://claude.ai/artifact/Md9gp7YWRAzthem9arVSZD
