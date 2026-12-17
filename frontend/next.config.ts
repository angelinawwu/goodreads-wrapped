import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // proxy.ts runs on every route, and Next cuts request bodies off at 10MB
    // when a proxy is set. Diorama Studio books are saved whole through
    // /api/diorama and outgrow that, which broke every save to disk.
    proxyClientMaxBodySize: "200mb",
  },
};

export default nextConfig;
