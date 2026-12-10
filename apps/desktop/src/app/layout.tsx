import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Visual Skill Pipeline Designer",
  description: "Desktop IDE for AI Agent Skills and Multi-CLI Workflow Orchestration",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}
