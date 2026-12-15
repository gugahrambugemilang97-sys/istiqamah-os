import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // File migrasi SQL dibaca saat runtime oleh ensureSchema(); sertakan dalam bundle serverless
  outputFileTracingIncludes: { "/api/**": ["./db/migrations/**"] },
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
