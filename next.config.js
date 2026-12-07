const withPWA = require("@ducanh2912/next-pwa").default({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  register: true,
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    // The default keeps a copy of every /api/ answer and serves it when the
    // server takes over 10 s, so a slow PDF came back as an older saved copy
    // (e.g. an order list from before it was edited). Never cache /api/.
    // Same cacheName as the default entry, so this one replaces it.
    runtimeCaching: [
      {
        urlPattern: ({ sameOrigin, url: { pathname } }) =>
          sameOrigin && pathname.startsWith("/api/"),
        handler: "NetworkOnly",
        method: "GET",
        options: { cacheName: "apis" },
      },
    ],
    disableDevLogs: true,
    // Without these, a deployed update sits as an installed-but-inactive
    // service worker until every tab of the app is closed, so a redeploy
    // silently keeps serving the previous build's JS to anyone with a tab
    // open. Take over immediately instead.
    skipWaiting: true,
    clientsClaim: true,
  },
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // `next dev` must never share a build folder with the production server
  // (`next start` on port 3000): dev overwrites .next, and the live site then
  // loses its JavaScript. Keep dev output in its own folder.
  distDir: process.env.NEXT_DIST_DIR || (process.env.NODE_ENV === "development" ? ".next-dev" : ".next"),
  // playwright-core has optional requires (chromium-bidi, kerberos, …) for
  // protocols/drivers this app never uses; bundling it for the PDF route
  // handler makes webpack try to resolve those and fail the build. Keeping
  // it external makes Node `require` it directly at runtime instead.
  experimental: {
    serverComponentsExternalPackages: ["playwright-core"],
    // Import only the icons used instead of the whole icon set.
    optimizePackageImports: ["@tabler/icons-react", "motion"],
  },
  images: {
    // Allow Supabase Storage-served images (local + tunnel domain).
    remotePatterns: [
      { protocol: "http", hostname: "localhost" },
      { protocol: "http", hostname: "127.0.0.1" },
      { protocol: "https", hostname: "**" },
    ],
  },
};

module.exports = withPWA(nextConfig);
