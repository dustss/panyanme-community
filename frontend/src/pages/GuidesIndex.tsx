import { useEffect } from "react";
import { Link } from "react-router-dom";
import { GUIDE_ARTICLES } from "../content/guides";
import { Footer } from "../components/Footer";
import { Header } from "../components/Header";
import { applySeo, breadcrumbJsonLd } from "../utils/seo";
import { beginnerFriendlyPath, guidePath, guidesIndexPath } from "../utils/seoPaths";

export function GuidesIndex() {
  useEffect(() => {
    return applySeo({
      title: "室内攀岩入门与训练指南",
      description: "收录适合新手和持续训练者的室内攀岩指南，包括第一次去抱石馆、V 级难度理解和同城选馆方法。",
      path: guidesIndexPath(),
      jsonLd: [
        breadcrumbJsonLd([
          { name: "首页", path: "/" },
          { name: "攀岩指南", path: guidesIndexPath() },
        ]),
        {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: "室内攀岩入门与训练指南",
          description: "适合新手和持续训练者的室内攀岩指南合集。",
        },
      ],
    });
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 md:py-6">
        <nav className="text-xs text-ink-500">
          <Link to="/" className="hover:text-ink-900">
            首页
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <span>攀岩指南</span>
        </nav>

        <section className="mt-4 rounded-3xl border border-ink-200 bg-white p-5 md:p-6">
          <h1 className="text-2xl font-semibold text-ink-900">室内攀岩入门与训练指南</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-ink-700">
            这里整理了适合自然搜索入口的高意图内容。你可以先看第一次去抱石馆该准备什么，
            再继续看 V 级难度和同城选馆方法，最后回到具体城市页、岩馆页和线路页做下一步选择。
          </p>
          <div className="mt-4">
            <Link to={beginnerFriendlyPath()} className="btn text-xs">
              先看新手友好线路
            </Link>
          </div>
        </section>

        <section className="mt-6 space-y-4">
          {GUIDE_ARTICLES.map((article) => (
            <Link
              key={article.slug}
              to={guidePath(article.slug)}
              className="block rounded-2xl border border-ink-200 bg-white p-5 transition hover:border-ink-400"
            >
              <h2 className="text-lg font-semibold text-ink-900">{article.title}</h2>
              <p className="mt-2 text-sm leading-6 text-ink-700">{article.description}</p>
            </Link>
          ))}
        </section>
      </main>
      <Footer />
    </div>
  );
}
