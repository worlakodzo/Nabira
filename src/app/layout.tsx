import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/world";

export const metadata: Metadata = {
  title: "Nabira",
  description: "AI inventory and procurement agents that keep a business stocked — with a human in control of every purchase.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Applied before first paint so there's no flash of the wrong theme. Light is the default.
const THEME_SCRIPT = `try{var t=localStorage.getItem("nabira.theme");document.documentElement.dataset.theme=t==="dark"||t==="system"?t:"light"}catch(e){document.documentElement.dataset.theme="light"}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-screen antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
