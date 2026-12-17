import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { getEnv } from "@/config/env";
import { getDb } from "@/db";

/**
 * Resource-centre articles. Text lives in files (content/articles/<locale>/<slug>.md, JSON front matter);
 * review state lives in the database (article_reviews) and overrides the file's `status`.
 * Workflow: draft -> in_review -> approved -> published -> withdrawn.
 * Only PUBLISHED articles are public in production; elsewhere drafts are visible and labelled.
 */
export type ArticleStatus = "draft" | "in_review" | "approved" | "published" | "withdrawn";
export const ARTICLE_TRANSITIONS: Record<ArticleStatus, ArticleStatus[]> = {
  draft: ["in_review"],
  in_review: ["approved", "draft"],
  approved: ["published", "draft"],
  published: ["withdrawn"],
  withdrawn: ["draft"],
};

export interface ArticleMeta {
  slug: string;
  locale: string;
  topic: string;
  title: string;
  summary: string;
  status: ArticleStatus;
  revision: number;
  revisedAt: string;
  author: string;
  reviewer: string | null;
  reviewedAt: string | null;
  readingMinutes: number;
  related: string[];
  sources: { title: string; publisher: string; url: string; accessedAt: string }[];
}
export interface Article extends ArticleMeta {
  body: string;
}

const ROOT = path.join(process.cwd(), "content", "articles");

export function parseArticle(raw: string): Article {
  const m = /^---json\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/.exec(raw);
  if (!m) throw new Error("article is missing JSON front matter");
  const meta = JSON.parse(m[1]!) as ArticleMeta;
  return { ...meta, body: m[2]!.trim() };
}

declare global {
  var __hfyArticles: Article[] | undefined;
}
export function loadArticles(): Article[] {
  if (globalThis.__hfyArticles && getEnv().APP_ENV !== "development") return globalThis.__hfyArticles;
  const out: Article[] = [];
  if (existsSync(ROOT)) {
    for (const locale of readdirSync(ROOT)) {
      const dir = path.join(ROOT, locale);
      for (const file of readdirSync(dir).filter((f) => f.endsWith(".md"))) out.push(parseArticle(readFileSync(path.join(dir, file), "utf8")));
    }
  }
  globalThis.__hfyArticles = out;
  return out;
}

async function reviewOverlay(): Promise<Map<string, { status: ArticleStatus; reviewer: string | null; reviewedAt: string | null; revision: number }>> {
  const map = new Map<string, { status: ArticleStatus; reviewer: string | null; reviewedAt: string | null; revision: number }>();
  try {
    const db = await getDb();
    const r = await db.query<{ slug: string; locale: string; status: ArticleStatus; reviewer: string | null; reviewed_at: string | null; revision: number }>("SELECT slug, locale, status, reviewer, reviewed_at, revision FROM article_reviews");
    for (const row of r.rows) map.set(`${row.locale}/${row.slug}`, { status: row.status, reviewer: row.reviewer, reviewedAt: row.reviewed_at ? new Date(row.reviewed_at).toISOString() : null, revision: row.revision });
  } catch {
    /* database unavailable: file status applies */
  }
  return map;
}

/** All articles with their effective status. A review of an older revision does not carry over to a newer text. */
export async function allArticles(): Promise<Article[]> {
  const overlay = await reviewOverlay();
  return loadArticles().map((a) => {
    const o = overlay.get(`${a.locale}/${a.slug}`);
    if (o && o.revision === a.revision) return { ...a, status: o.status, reviewer: o.reviewer, reviewedAt: o.reviewedAt };
    // No review record for this text: the configured default applies (the file itself is the authoring draft).
    return a.status === "draft" ? { ...a, status: defaultStatus() } : a;
  });
}

/** Status of a guide without a review record for its current text. */
export function defaultStatus(): ArticleStatus {
  return getEnv().ARTICLES_DEFAULT_STATUS;
}

export function isPublic(a: Pick<Article, "status">, appEnv = getEnv().APP_ENV): boolean {
  if (a.status === "withdrawn") return false;
  return appEnv === "production" ? a.status === "published" : true;
}

export async function visibleArticles(locale?: string): Promise<Article[]> {
  return (await allArticles()).filter((a) => isPublic(a) && (!locale || a.locale === locale));
}

export async function setArticleStatus(input: { slug: string; locale: string; to: ArticleStatus; reviewer: string; note?: string }): Promise<void> {
  const article = loadArticles().find((a) => a.slug === input.slug && a.locale === input.locale);
  if (!article) throw new Error("article_not_found");
  const db = await getDb();
  const cur = await db.query<{ status: ArticleStatus; revision: number }>("SELECT status, revision FROM article_reviews WHERE slug = $1 AND locale = $2", [input.slug, input.locale]);
  const from: ArticleStatus = cur.rows[0] && cur.rows[0].revision === article.revision ? cur.rows[0].status : article.status === "draft" ? defaultStatus() : article.status;
  if (!ARTICLE_TRANSITIONS[from].includes(input.to)) throw new Error(`invalid_transition:${from}->${input.to}`);
  const reviewed = input.to === "approved" || input.to === "published";
  await db.query(
    `INSERT INTO article_reviews (slug, locale, revision, status, reviewer, reviewed_at, published_at, withdrawn_at, note, updated_at)
     VALUES ($1,$2,$3,$4,$5, CASE WHEN $6 THEN now() ELSE NULL END, CASE WHEN $4 = 'published' THEN now() ELSE NULL END, CASE WHEN $4 = 'withdrawn' THEN now() ELSE NULL END, $7, now())
     ON CONFLICT (slug, locale) DO UPDATE SET revision = EXCLUDED.revision, status = EXCLUDED.status,
       reviewer = COALESCE(EXCLUDED.reviewer, article_reviews.reviewer),
       reviewed_at = COALESCE(EXCLUDED.reviewed_at, article_reviews.reviewed_at),
       published_at = COALESCE(EXCLUDED.published_at, article_reviews.published_at),
       withdrawn_at = EXCLUDED.withdrawn_at, note = EXCLUDED.note, updated_at = now()`,
    [input.slug, input.locale, article.revision, input.to, reviewed || from !== "draft" ? input.reviewer : null, reviewed, input.note ?? null],
  );
}

// ---- Minimal, safe Markdown subset -> typed blocks (no HTML passthrough at all) ----
export type Inline = { t: "text"; v: string } | { t: "strong"; v: string } | { t: "link"; v: string; href: string };
export type Block = { t: "h2" | "h3" | "p"; inline: Inline[] } | { t: "ul" | "ol"; items: Inline[][] };

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(((?:https?:\/\/|\/)[^)\s]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: "strong", v: m[1] });
    else out.push({ t: "link", v: m[2]!, href: m[3]! });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}

export function parseBody(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let list: { t: "ul" | "ol"; items: Inline[][] } | null = null;
  const flush = () => {
    if (para.length) blocks.push({ t: "p", inline: parseInline(para.join(" ")) });
    para = [];
    if (list) blocks.push(list);
    list = null;
  };
  for (const line of body.split(/\r?\n/)) {
    const l = line.trim();
    if (l === "") flush();
    else if (l.startsWith("### ")) {
      flush();
      blocks.push({ t: "h3", inline: parseInline(l.slice(4)) });
    } else if (l.startsWith("## ")) {
      flush();
      blocks.push({ t: "h2", inline: parseInline(l.slice(3)) });
    }
    else if (/^- /.test(l)) {
      if (para.length || (list && list.t !== "ul")) flush();
      (list ??= { t: "ul", items: [] }).items.push(parseInline(l.slice(2)));
    } else if (/^\d+\. /.test(l)) {
      if (para.length || (list && list.t !== "ol")) flush();
      (list ??= { t: "ol", items: [] }).items.push(parseInline(l.replace(/^\d+\. /, "")));
    } else {
      if (list) flush();
      para.push(l);
    }
  }
  flush();
  return blocks;
}
