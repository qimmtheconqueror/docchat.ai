import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "DocChat AI — A little clarity, a conversation away",
  description: "Chat, explore ideas, and understand your PDFs with Gemini. A private, in-memory document assistant.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
