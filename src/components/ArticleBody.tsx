import Link from "next/link";
import type { Block, Inline } from "@/content/articles";

function Inl({ items }: { items: Inline[] }) {
  return (
    <>
      {items.map((x, i) =>
        x.t === "text" ? (
          <span key={i}>{x.v}</span>
        ) : x.t === "strong" ? (
          <strong key={i}>{x.v}</strong>
        ) : x.href.startsWith("/") ? (
          <Link key={i} href={x.href}>
            {x.v}
          </Link>
        ) : (
          <a key={i} href={x.href} rel="noopener noreferrer external">
            {x.v}
          </a>
        ),
      )}
    </>
  );
}

/** Renders the parsed Markdown subset. There is no raw HTML path, so article text cannot inject markup. */
export function ArticleBody({ blocks }: { blocks: Block[] }) {
  return (
    <div className="article">
      {blocks.map((b, i) => {
        if ("inline" in b) {
          const Tag = b.t;
          return (
            <Tag key={i}>
              <Inl items={b.inline} />
            </Tag>
          );
        }
        const items = b.items.map((it, j) => <li key={j}><Inl items={it} /></li>);
        return b.t === "ul" ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>;
      })}
    </div>
  );
}
