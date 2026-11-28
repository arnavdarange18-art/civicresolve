import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// The loopback API uses the same project ID as the compiled browser bundle.
function authManifest(): Plugin {
  let projectId: string | null = null;
  return {
    name: "civicresolve-auth-config",
    configResolved(config) {
      const keys = ["VITE_FIREBASE_API_KEY", "VITE_FIREBASE_AUTH_DOMAIN", "VITE_FIREBASE_PROJECT_ID", "VITE_FIREBASE_APP_ID"];
      const missing = keys.filter(key => !config.env[key]?.trim());
      if (missing.length > 0 && missing.length < keys.length) {
        throw new Error("Incomplete Firebase Web app configuration. Set " + missing.join(", "));
      }
      projectId = config.env.VITE_FIREBASE_PROJECT_ID?.trim() || null;
    },
    generateBundle() {
      this.emitFile({type: "asset", fileName: "auth-config.json", source: JSON.stringify({projectId: projectId})});
    },
  };
}

export default defineConfig({
  plugins: [
    authManifest(),
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "CivicResolve",
        short_name: "CivicResolve",
        description: "Report civic issues in your language and track them to resolution.",
        theme_color: "#0F2420",
        background_color: "#F6F3EC",
        display: "standalone",
        start_url: "/",
        scope: "/",
        id: "/",
        lang: "en",
        categories: ["government", "utilities"],
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
        ],
        shortcuts: [{ name: "Report an issue", url: "/app/report" }, { name: "Track a complaint", url: "/track" }],
      },
      includeAssets: ["icon.svg", "apple-touch-icon.png"],
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,webp,webmanifest}"],
        navigateFallbackDenylist: [/^\/api/],
        // Public, non-personal data may be served from the cache when offline, but the network always wins when it is available.
        // Personal data (/me/*, /complaints/*, /staff/*) is never cached.
        runtimeCaching: [
          { urlPattern: ({ url }) => /^\/(track|public)\//.test(url.pathname) && url.origin !== self.location.origin || url.origin === self.location.origin && /^\/api\/(track|public)\//.test(url.pathname), handler: "NetworkFirst", options: { cacheName: "public-api", networkTimeoutSeconds: 5, expiration: { maxEntries: 40, maxAgeSeconds: 86400 } } },
          { urlPattern: ({ url }) => url.hostname === "tile.openstreetmap.org", handler: "CacheFirst", options: { cacheName: "map-tiles", expiration: { maxEntries: 150, maxAgeSeconds: 604800 } } },
        ],
      },
    }),
  ],
});
