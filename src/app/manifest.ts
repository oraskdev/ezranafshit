import type { MetadataRoute } from "next";
import { brand } from "@/config/brand";

/** Web app manifest: makes the site installable. All naming comes from the single brand configuration. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${brand.nameHe} · ${brand.nameEn}`,
    short_name: brand.shortName,
    description: brand.taglineHe,
    lang: "he",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: brand.backgroundColor,
    theme_color: brand.themeColor,
    categories: ["health", "lifestyle"],
    icons: [
      { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/brand/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      { src: brand.iconPath, sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
    shortcuts: [{ name: "עזרה עכשיו", url: "/help", icons: [{ src: "/brand/icon-192.png", sizes: "192x192" }] }],
  };
}
