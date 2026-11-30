import type { MetadataRoute } from "next";
import { office } from "@/lib/office";

// Served at /manifest.webmanifest, so the installed app carries this office's name.
export default function manifest(): MetadataRoute.Manifest {
  const icon = (size: number, purpose: "any" | "maskable", name = "icon") => ({ src: `/icons/${name}-${size}.png`, sizes: `${size}x${size}`, type: "image/png", purpose });
  return {
    id: "/?source=pwa",
    name: `${office.brand} — محاماة واستشارات قانونية`,
    short_name: office.appName,
    description: `${office.brand} للمحاماة والاستشارات القانونية في الأردن: الخدمات، حجز الاستشارات، ونظام إدارة المكتب والمساعد الذكي.`,
    lang: "ar",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    display_override: ["window-controls-overlay", "standalone", "minimal-ui"],
    orientation: "any",
    background_color: "#0b1526",
    theme_color: "#0b1526",
    categories: ["legal", "business", "productivity"],
    icons: [icon(192, "any"), icon(512, "any"), icon(192, "maskable", "maskable"), icon(512, "maskable", "maskable")],
    shortcuts: [
      { name: "حجز استشارة", url: "/#booking", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "نظام المكتب", url: "/app", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
    ],
  };
}
