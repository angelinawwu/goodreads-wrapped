import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // proxy.ts runs on every route, and Next cuts request bodies off at 10MB
    // when a proxy is set. Diorama Studio books are saved whole through
    // /api/diorama and outgrow that, which broke every save to disk.
    proxyClientMaxBodySize: "200mb",
  },
  // The Diorama API routes build paths into public/diorama/uploads, so file
  // tracing copied every uploaded image (~300MB) into their functions, past
  // Vercel's 250MB limit, and every deployment failed. The routes only write
  // there in development, and public/ is served statically anyway.
  outputFileTracingExcludes: {
    "*": ["public/diorama/uploads/**"],
  },
};

export default nextConfig;
