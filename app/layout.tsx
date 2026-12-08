import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sun Pilates 수업관리",
  description: "개인·그룹 필라테스 수업 기록",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#22615c" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
