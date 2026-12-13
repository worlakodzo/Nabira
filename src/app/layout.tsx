import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Nabira",
  description: "AI inventory and procurement agents that keep a business stocked — with a human in control of every purchase.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
