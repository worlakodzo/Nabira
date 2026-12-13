import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";
const backendOrigin = (() => {
  try {
    return process.env.AMPLIFY_BACKEND_URL ? new URL(process.env.AMPLIFY_BACKEND_URL).origin : "";
  } catch {
    return "";
  }
})();

// Production CSP. Inline scripts/styles are needed for Next's bootstrap, the pre-paint
// theme script and React Flow's positioning; everything else is same-origin.
const csp = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${backendOrigin ? ` ${backendOrigin}` : ""}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  ...(isProd
    ? [
        { key: "Content-Security-Policy", value: csp },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
      ]
    : []),
];

const nextConfig: NextConfig = {
  // The owner sign-in page talks to the Amplify backend from the browser. These two are
  // public by design (the publishable key only reaches /auth; tables have no grants).
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  },
  // Dev-only badge: keep it off the collapsed sidebar's bottom-left icons.
  devIndicators: { position: "bottom-right" },
  headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // Every page reads live world state, so Cache Components / PPR buy nothing here.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
