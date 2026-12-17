import type { MetadataRoute } from "next";
import { cookies } from "next/headers";
import { brand } from "@/config/brand";
import { translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

/**
 * Web app manifest: makes the site installable. Naming comes from the single brand configuration.
 * A person who chose the discreet option in settings gets a neutral name and icon on the home screen.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const discreet = (await cookies()).get("hfy_discreet")?.value === "1";
  const { locale } = await getPrefs();
  const neutral = translate(locale, "settings.discreetName");
  const icons: MetadataRoute.Manifest["icons"] = discreet
    ? [
        { src: "/brand/icon-discreet-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/brand/icon-discreet-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      ]
    : [
        { src: "/brand/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/brand/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/brand/icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
        { src: "/brand/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        { src: brand.iconPath, sizes: "any", type: "image/svg+xml", purpose: "any" },
      ];
  return {
    name: discreet ? neutral : `${brand.nameHe} · ${brand.nameEn}`,
    short_name: discreet ? neutral : brand.shortName,
    description: discreet ? "" : brand.taglineHe,
    lang: "he",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: brand.backgroundColor,
    theme_color: discreet ? "#F2F0EC" : brand.themeColor,
    categories: discreet ? ["productivity"] : ["health", "lifestyle"],
    icons,
    shortcuts: discreet ? [] : [{ name: "עזרה עכשיו", url: "/help", icons: [{ src: "/brand/icon-192.png", sizes: "192x192" }] }],
  };
}
