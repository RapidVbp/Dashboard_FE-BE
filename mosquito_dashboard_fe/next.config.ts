import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
    output: 'standalone',
  devIndicators:false,
  // Old feedback notifications still link to the retired review page.
  async redirects() {
    return [{ source: '/feedback/manage', destination: '/feedback', permanent: true }]
  },
};

export default nextConfig;
