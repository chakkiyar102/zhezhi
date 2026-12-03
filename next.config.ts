import type { NextConfig } from "next";

const isGhPages = process.env.GITHUB_PAGES === "true";

const nextConfig: NextConfig = {
  transpilePackages: ["three"],
  ...(isGhPages
    ? {
        output: "export",
        basePath: "/zhezhi",
        assetPrefix: "/zhezhi/",
        images: { unoptimized: true },
      }
    : {}),
};

export default nextConfig;
