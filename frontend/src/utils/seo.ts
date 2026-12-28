import { OG_IMAGE_PATH, SITE_DESCRIPTION, SITE_NAME, publicPath } from "../config/site";

const DEFAULT_TITLE = SITE_NAME;
const DEFAULT_DESCRIPTION = SITE_DESCRIPTION;
const DEFAULT_IMAGE = publicPath(OG_IMAGE_PATH);

interface SeoInput {
  title?: string;
  description?: string;
  path?: string;
  image?: string | null;
  robots?: string;
  jsonLd?: Array<Record<string, unknown>>;
}

function upsertMeta(selector: string, attrs: Record<string, string>) {
  let node = document.head.querySelector<HTMLMetaElement>(selector);
  if (!node) {
    node = document.createElement("meta");
    document.head.appendChild(node);
  }
  Object.entries(attrs).forEach(([key, value]) => node!.setAttribute(key, value));
}

function upsertLink(selector: string, attrs: Record<string, string>) {
  let node = document.head.querySelector<HTMLLinkElement>(selector);
  if (!node) {
    node = document.createElement("link");
    document.head.appendChild(node);
  }
  Object.entries(attrs).forEach(([key, value]) => node!.setAttribute(key, value));
}

function removeGeneratedJsonLd() {
  document
    .querySelectorAll('script[data-managed-seo="json-ld"]')
    .forEach((node) => node.parentElement?.removeChild(node));
}

function renderJsonLd(items: Array<Record<string, unknown>>) {
  removeGeneratedJsonLd();
  items.forEach((item) => {
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.dataset.managedSeo = "json-ld";
    script.text = JSON.stringify(item);
    document.head.appendChild(script);
  });
}

export function applySeo(input: SeoInput): () => void {
  const title = input.title?.trim() || DEFAULT_TITLE;
  const description = input.description?.trim() || DEFAULT_DESCRIPTION;
  const path = input.path ?? "/";
  const canonical = publicPath(path);
  const image = input.image?.trim() || DEFAULT_IMAGE;
  const robots = input.robots?.trim() || "index,follow";

  document.title = title;
  upsertMeta('meta[name="description"]', { name: "description", content: description });
  upsertMeta('meta[property="og:title"]', { property: "og:title", content: title });
  upsertMeta('meta[property="og:description"]', { property: "og:description", content: description });
  upsertMeta('meta[property="og:url"]', { property: "og:url", content: canonical });
  upsertMeta('meta[property="og:image"]', { property: "og:image", content: image });
  upsertMeta('meta[name="twitter:title"]', { name: "twitter:title", content: title });
  upsertMeta('meta[name="twitter:description"]', { name: "twitter:description", content: description });
  upsertMeta('meta[name="twitter:image"]', { name: "twitter:image", content: image });
  upsertMeta('meta[name="robots"]', { name: "robots", content: robots });
  upsertLink('link[rel="canonical"]', { rel: "canonical", href: canonical });

  if (input.jsonLd?.length) {
    renderJsonLd(input.jsonLd);
  } else {
    removeGeneratedJsonLd();
  }

  return () => {
    document.title = DEFAULT_TITLE;
    upsertMeta('meta[name="description"]', { name: "description", content: DEFAULT_DESCRIPTION });
    upsertMeta('meta[property="og:title"]', { property: "og:title", content: DEFAULT_TITLE });
    upsertMeta('meta[property="og:description"]', {
      property: "og:description",
      content: DEFAULT_DESCRIPTION,
    });
    upsertMeta('meta[property="og:url"]', { property: "og:url", content: publicPath("/") });
    upsertMeta('meta[property="og:image"]', { property: "og:image", content: DEFAULT_IMAGE });
    upsertMeta('meta[name="twitter:title"]', { name: "twitter:title", content: DEFAULT_TITLE });
    upsertMeta('meta[name="twitter:description"]', {
      name: "twitter:description",
      content: DEFAULT_DESCRIPTION,
    });
    upsertMeta('meta[name="twitter:image"]', { name: "twitter:image", content: DEFAULT_IMAGE });
    upsertMeta('meta[name="robots"]', { name: "robots", content: "index,follow" });
    upsertLink('link[rel="canonical"]', { rel: "canonical", href: publicPath("/") });
    removeGeneratedJsonLd();
  };
}

export function websiteJsonLd(): Record<string, unknown> {
  const url = publicPath("/");
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: DEFAULT_TITLE,
    url,
    description: DEFAULT_DESCRIPTION,
    potentialAction: {
      "@type": "SearchAction",
      target: `${url}?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
}

export function breadcrumbJsonLd(items: Array<{ name: string; path: string }>): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: publicPath(item.path),
    })),
  };
}
