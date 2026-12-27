import type { NextConfig } from "next";

const apiProxyTarget = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:43124";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      { source: "/health", destination: `${apiProxyTarget}/health` },
      { source: "/api/:path*", destination: `${apiProxyTarget}/api/:path*` },
      { source: "/mcp", destination: `${apiProxyTarget}/mcp` },
    ];
  },
};

export default nextConfig;
