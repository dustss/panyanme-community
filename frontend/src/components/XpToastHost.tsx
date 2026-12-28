import { useEffect, useState } from "react";
import { XP_TOAST_EVENT } from "../xpToast";

export function XpToastHost() {
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const onEv = (e: Event) => {
      const ce = e as CustomEvent<{ text: string }>;
      const t = ce.detail?.text;
      if (!t) return;
      setMsg(t);
      window.setTimeout(() => setMsg(null), 3200);
    };
    window.addEventListener(XP_TOAST_EVENT, onEv);
    return () => window.removeEventListener(XP_TOAST_EVENT, onEv);
  }, []);

  if (!msg) return null;
  return (
    <div
      className="pointer-events-none fixed bottom-6 left-1/2 z-[100] max-w-[min(90vw,20rem)] -translate-x-1/2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-center text-sm font-medium text-amber-950 shadow-lg"
      role="status"
    >
      {msg}
    </div>
  );
}
