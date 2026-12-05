import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Chat and PDF contents are private, request-scoped data.
  cacheComponents: false,
  serverExternalPackages: ["pdf-lib"],
  outputFileTracingIncludes: {
    "/api/chat": [
      "./node_modules/pdf-lib/cjs/**/*", "./node_modules/pdf-lib/package.json",
      "./node_modules/@pdf-lib/standard-fonts/**/*", "./node_modules/@pdf-lib/upng/**/*",
      "./node_modules/pako/**/*", "./node_modules/tslib/**/*",
    ],
  },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
};

export default nextConfig;
