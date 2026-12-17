# Search visibility (SEO and assistant visibility)

Owner's priority since 2026-12-17. The site is a public pilot (decision D41). No third-party analytics run on the
site (decision D36): visits are counted by the site itself (admin → תנועה ומבקרים); search impressions, clicks and
positions exist only in Google Search Console and Bing Webmaster Tools.

## What is in place

| Area | Implementation |
|---|---|
| Crawl access | `robots.txt` allows public pages for all crawlers and names search and assistant crawlers (Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, GPTBot, PerplexityBot, ClaudeBot and others); conversation, account, admin and API paths are disallowed and sent with `noindex` and `no-store` |
| Sitemap | `/sitemap.xml`: every public page in every language and every readable article, each with its language alternates (`hreflang`) |
| Languages | one address per language: `?lang=en|ar|ru` for site pages (Hebrew without a parameter), `/resources/<lang>/…` for guides; canonical and `hreflang` on every page; header and footer links keep the page's language |
| First-visit language | the browser's language when the site offers it, otherwise Hebrew; a saved choice wins on later visits, the address wins over both |
| Titles and descriptions | written for the searches found in the desk research (`config/seo.json`): "עזרה נפשית בחינם", "free emotional support chat", "دعم نفسي مجاني", "бесплатная эмоциональная поддержка" and similar, without claiming therapy |
| Home page content | plain text about the service, links to the main guides in the reader's language, six common questions |
| Structured data | `WebSite`, `Organization` and `FAQPage` on the home page; `Article` with `citation` (the article's sources) and `BreadcrumbList` on each guide |
| Social previews | 1200×630 images per language (`public/brand/og-*.png`, rebuilt by `tsx scripts/make-og.ts`) |
| Assistants | `/llms.txt`: what the service is and is not, the main pages and every readable guide per language |
| Fast discovery | IndexNow (`/indexnow.txt`, `pnpm seo:indexnow`): Bing, Yandex and other participating engines are told about every page; run after content changes |
| Content | 32 topics in Hebrew; translations into English, Arabic and Russian follow (see the content plan) |
| Competitors | desk research of who appears today, per language (admin → קידום בחיפוש; `docs/SEO_RESEARCH.md`) |

## Owner steps (only the owner can do these)

1. Google Search Console: a **Domain** property for `ezranafshit.com` (the TXT record is in DNS), then Sitemaps →
   `https://ezranafshit.com/sitemap.xml`. "Couldn't fetch" right after submitting is normal for a new property and
   clears by itself; URL Inspection → Request indexing speeds up the home page and a few guides.
2. Bing Webmaster Tools: verify (the CNAME record is in DNS) or import from Search Console; add the same sitemap.
3. Links from trusted sites matter most for a new domain. Examples of places that may link to a free, non-profit
   resource: community and municipal welfare pages, student unions, organisations of new immigrants, Arabic-language
   community sites, health and wellbeing newsletters. Contacting them is the owner's decision; nothing was sent.

## What cannot be promised

Rankings and impressions depend on the search engines. A new domain usually needs weeks to months before it appears
for competitive searches such as "עזרה נפשית". Health topics are judged strictly on trust: professional review of
the guides (task SEO-1) and an "about" page that names who is responsible will help more than any technical change.

## Content plan (next)

- Translate the ten newest Hebrew guides into English, Arabic and Russian.
- Guides that answer questions people ask in Israel: support for evacuees and families of hostages and soldiers,
  loneliness of new immigrants, emotional support for Arabic speakers, rights and services by health fund. Each needs
  official sources and, for rights, a link to the official page rather than stated amounts.
- Professional and native-speaker review, then the review status on each guide changes from draft.
- Measure with Search Console: which searches show the site, which pages get clicks; write for what people search.
