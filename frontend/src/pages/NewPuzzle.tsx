import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { RouteForm } from "../components/forms/RouteForm";
import {
  RockSamImageEditor,
  type RockSamRouteImageUrls,
} from "../components/RockSamImageEditor";
import type { HoldsColor } from "../types";
import type { HoldColorSampleOp } from "../utils/holdsColorFromImage";
import { useViewportLayout } from "../hooks/useViewportLayout";

/** 脑攀题目投稿：须选城市与岩馆，岩点几何随线路落库。 */
export function NewPuzzle() {
  const layout = useViewportLayout();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [prefill, setPrefill] = useState<RockSamRouteImageUrls | null>(null);
  const [holdColorRgbSamples, setHoldColorRgbSamples] = useState<
    [number, number, number][]
  >([]);
  const [formHoldsColor, setFormHoldsColor] = useState<HoldsColor | null>(null);
  const [continueCreateSignal, setContinueCreateSignal] = useState(0);

  const onHoldColorSample = useCallback((op: HoldColorSampleOp) => {
    setHoldColorRgbSamples((prev) => {
      switch (op.kind) {
        case "reset":
          return [];
        case "append":
          return [...prev, op.rgb].slice(-16);
        case "removeAt": {
          const i = op.index;
          if (i < 0 || i >= prev.length) return prev;
          return [...prev.slice(0, i), ...prev.slice(i + 1)];
        }
        default:
          return prev;
      }
    });
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <Link to="/brain" className="text-xs text-ink-500 hover:text-ink-900">
          ← 返回脑攀题库
        </Link>
        <h1 className="mt-3 text-xl font-semibold">投稿脑攀题目</h1>
        <p className="mt-1 text-sm text-ink-600">
          一张岩壁照片 + 标注岩点，并选择城市与岩馆后投稿，进入脑攀题库供他人练习。
        </p>

        <div className="mt-6 space-y-8">
          <RockSamImageEditor
            onRockSamMainImageUploaded={setPrefill}
            onHoldColorSample={onHoldColorSample}
            holdsColor={formHoldsColor}
            resetSelectionSignal={continueCreateSignal}
          />
          <section className="rounded-2xl border border-ink-200 bg-white p-4 md:p-6">
            <h2 className="mb-4 text-sm font-semibold text-ink-900">题目信息</h2>
            <RouteForm
              prefillImages={prefill}
              hideMainImageUpload
              puzzleSubmission
              holdColorRgbSamples={holdColorRgbSamples}
              onHoldsColorChange={setFormHoldsColor}
              cancelTo="/brain"
              onCreated={(route) => {
                void qc.invalidateQueries({ queryKey: ["brain-puzzles"] });
                nav(`/brain/${route.id}`, { replace: true });
              }}
              onCreateAnother={() => {
                setPrefill(null);
                setHoldColorRgbSamples([]);
                setFormHoldsColor(null);
                setContinueCreateSignal((n) => n + 1);
              }}
            />
          </section>
        </div>
        {layout === "mobile" && <div className="h-8" />}
      </main>
      <Footer />
    </div>
  );
}
