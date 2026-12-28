import { useEffect } from "react";
import { Link, useParams } from "react-router-dom";
import { GUIDE_ARTICLES_BY_SLUG } from "../content/guides";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { ErrorBlock } from "../components/Loading";
import { SITE_NAME } from "../config/site";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import {
  beginnerFriendlyPath,
  difficultyPath,
  guidePath,
  guidesIndexPath,
} from "../utils/seoPaths";

export function GuideDetail() {
  const { guideSlug } = useParams<{ guideSlug: string }>();
  const guide = guideSlug ? GUIDE_ARTICLES_BY_SLUG[guideSlug] : null;

  useEffect(() => {
    if (!guide) return;
    return applySeo({
      title: `${guide.title} | ${SITE_NAME}`,
      description: guide.description,
      path: guidePath(guide.slug),
      jsonLd: [
        breadcrumbJsonLd([
          { name: "首页", path: "/" },
          { name: "攀岩指南", path: guidesIndexPath() },
          { name: guide.title, path: guidePath(guide.slug) },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "Article",
          headline: guide.title,
          description: guide.description,
          mainEntityOfPage: guidePath(guide.slug),
        },
      ],
    });
  }, [guide]);

  if (!guide) {
    return (
      <div className="flex min-h-screen flex-col bg-ink-50">
        <Header />
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6">
          <ErrorBlock message="指南不存在或已下架。" />
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-4 md:py-6">
        <nav className="text-xs text-ink-500">
          <Link to="/" className="hover:text-ink-900">
            首页
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <Link to={guidesIndexPath()} className="hover:text-ink-900">
            攀岩指南
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <span>{guide.title}</span>
        </nav>

        <article className="mt-4 rounded-3xl border border-ink-200 bg-white p-5 md:p-6">
          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">指南</p>
          <h1 className="mt-2 text-2xl font-semibold text-ink-900">{guide.title}</h1>
          <p className="mt-4 text-sm leading-7 text-ink-700">{guide.intro}</p>

          {guide.difficultyLinks?.length ? (
            <div className="mt-5 flex flex-wrap gap-2">
              {guide.difficultyLinks.map((difficulty) => (
                <Link key={difficulty} to={difficultyPath(difficulty)} className="chip px-3 py-1 text-xs">
                  {difficulty} 线路
                </Link>
              ))}
              <Link to={beginnerFriendlyPath()} className="chip px-3 py-1 text-xs">
                新手友好线路
              </Link>
            </div>
          ) : null}

          <div className="mt-8 space-y-8">
            {guide.sections.map((section) => (
              <section key={section.title}>
                <h2 className="text-lg font-semibold text-ink-900">{section.title}</h2>
                <div className="mt-3 space-y-3">
                  {section.body.map((paragraph) => (
                    <p key={paragraph} className="text-sm leading-7 text-ink-700">
                      {paragraph}
                    </p>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </article>
      </main>
      <Footer />
    </div>
  );
}
