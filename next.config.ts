import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
