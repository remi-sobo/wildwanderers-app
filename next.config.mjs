import withPWAInit from "@ducanh2912/next-pwa";

// Service worker for the installable app (the next-pwa line in the stack,
// via the maintained @ducanh2912 fork). Generated into public/ at build
// time and gitignored; disabled in dev so it never caches a dev server.
const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Pop-ups moved from Business to Fitness. The old addresses answer 301 so
  // a bookmark, a home-screen shortcut or an old link still lands.
  async redirects() {
    return [
      { source: "/business/popup", destination: "/fitness/popup", statusCode: 301 },
      { source: "/business/popup/:path*", destination: "/fitness/popup/:path*", statusCode: 301 },
    ];
  },
};

export default withPWA(nextConfig);
