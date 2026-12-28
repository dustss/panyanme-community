import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { GuestbookPanel } from "../components/GuestbookPanel";

export function MessagesPage({ shell = false }: { shell?: boolean }) {
  const inner = (
    <div className={shell ? "px-4 py-4" : "mx-auto w-full max-w-2xl flex-1 px-4 py-4 md:py-6"}>
      {!shell && <h1 className="mb-4 text-lg font-semibold text-ink-900">留言</h1>}
      {shell && (
        <div className="mb-3">
          <h1 className="text-lg font-semibold text-ink-900">留言</h1>
          <p className="mt-0.5 text-xs text-ink-500">全站公开留言墙</p>
        </div>
      )}
      <GuestbookPanel shell={shell} />
    </div>
  );

  if (shell) return inner;

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="flex-1">{inner}</main>
      <Footer />
    </div>
  );
}
