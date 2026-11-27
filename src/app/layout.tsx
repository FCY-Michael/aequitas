import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Aequitas",
  description: "AI 公平合約起草平台",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-Hant-TW">
      <body>{children}</body>
    </html>
  );
}
