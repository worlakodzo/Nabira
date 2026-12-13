import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/world";

export const metadata: Metadata = {
  title: "Nabira",
  description: "AI inventory and procurement agents that keep a business stocked — with a human in control of every purchase.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
