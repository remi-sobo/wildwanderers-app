import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import withPWAInit from "@ducanh2912/next-pwa";

// Service worker for the installable app (the next-pwa line in the stack,
// via the maintained @ducanh2912 fork). Generated into public/ at build
// time and gitignored; disabled in dev so it never caches a dev server.
const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  // The version check must reach the server or fail. An old cached answer
  // would offer a refresh that is not there.
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    runtimeCaching: [
      {
        urlPattern: ({ sameOrigin, url }) => sameOrigin && url.pathname === "/api/whats-new",
        handler: "NetworkOnly",
        options: { cacheName: "whats-new" },
      },
    ],
  },
});

// The version an open page compares itself with (specs/whats-new.md): a
// fingerprint of the code that ships, so a merge that only touches docs or
// tests asks nobody to refresh.
function buildFingerprint() {
  const hash = createHash("sha256");
  const files = readdirSync("src", { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !/\.test\.tsx?$/.test(e.name))
    .map((e) => join(e.parentPath, e.name))
    .sort();
  for (const f of [...files, "next.config.mjs", "package-lock.json"]) {
    hash.update(f).update("\0").update(readFileSync(f)).update("\0");
  }
  return hash.digest("hex").slice(0, 16);
}

/** @type {import('next').NextConfig} */
// Baseline security headers on every response. The CSP is report-only for
// now: it logs what it would block without breaking anything. Tighten it and
// switch to Content-Security-Policy once the reports are clean.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self), payment=()" },
  {
    key: "Content-Security-Policy-Report-Only",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://*.supabase.co",
      "media-src 'self' blob: https://*.supabase.co",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; "),
  },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  env: { APP_BUILD: buildFingerprint() },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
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
