import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { createClimbingPlan, updateClimbingPlan } from "../api/climbingPlans";
import { describeApiFailure } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { syncOnboardingAfterAction } from "../utils/onboardingSync";
import { GymCityPicker } from "./GymCityPicker";
import {
  DATE_SHORTCUTS,
  maxPlanDateOffset,
  planDateOffset,
  PLAN_TIME_SLOTS,
  VISIBILITY_OPTIONS,
} from "./climbingPlanConstants";
import type {
  ClimbingPlanCreatePayload,
  ClimbingPlanOut,
  PlanTimeSlot,
  PlanVisibility,
} from "../types";

export interface ClimbingPlanFormPrefill {
  gymId?: string;
  city?: string;
  planDate?: string;
  timeSlot?: PlanTimeSlot;
  note?: string;
}

interface Props {
  gymId?: string;
  gymName?: string;
  city?: string;
  existing?: ClimbingPlanOut | null;
  prefill?: ClimbingPlanFormPrefill | null;
  onSuccess?: () => void;
  onCancel?: () => void;
  compact?: boolean;
  showCityPicker?: boolean;
}

export function ClimbingPlanForm({
  gymId: initialGymId,
  gymName,
  city: initialCity,
  existing,
  prefill,
  onSuccess,
  onCancel,
  compact = false,
  showCityPicker = true,
}: Props) {
  const qc = useQueryClient();
  const { refreshMe } = useAuth();
  const [city, setCity] = useState(initialCity ?? prefill?.city ?? existing?.gym?.city ?? "");
  const [gymId, setGymId] = useState(initialGymId ?? prefill?.gymId ?? existing?.gym_id ?? "");
  const [planDate, setPlanDate] = useState(
    existing?.plan_date ?? prefill?.planDate ?? planDateOffset(0)
  );
  const [timeSlot, setTimeSlot] = useState<PlanTimeSlot>(
    existing?.time_slot ?? prefill?.timeSlot ?? "slot_1300_1530"
  );
  const [note, setNote] = useState(existing?.note ?? prefill?.note ?? "");
  const [visibility, setVisibility] = useState<PlanVisibility>(
    existing?.visibility ?? "public"
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (prefill) {
      if (prefill.planDate) setPlanDate(prefill.planDate);
      if (prefill.timeSlot) setTimeSlot(prefill.timeSlot);
      if (prefill.note !== undefined) setNote(prefill.note);
      if (prefill.gymId) setGymId(prefill.gymId);
      if (prefill.city) setCity(prefill.city);
    }
  }, [prefill]);

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!gymId) throw new Error("请选择岩馆");
      if (existing) {
        return updateClimbingPlan(existing.id, {
          plan_date: planDate,
          time_slot: timeSlot,
          note: note.trim() || null,
          visibility,
        });
      }
      const payload: ClimbingPlanCreatePayload = {
        gym_id: gymId,
        plan_date: planDate,
        time_slot: timeSlot,
        note: note.trim() || null,
        visibility,
      };
      return createClimbingPlan(payload);
    },
    onSuccess: async (plan) => {
      setError(null);
      if (!existing) {
        await syncOnboardingAfterAction(qc, refreshMe, plan.xp_award);
      }
      onSuccess?.();
    },
    onError: (e) => setError(describeApiFailure(e, "保存失败")),
  });

  return (
    <form
      className={clsx("space-y-4", compact ? "" : "rounded-xl border border-ink-200 bg-white p-4")}
      onSubmit={(e) => {
        e.preventDefault();
        saveMut.mutate();
      }}
    >
      {!compact && (
        <div>
          <h3 className="text-sm font-semibold text-ink-900">
            {existing ? "编辑单次计划" : "单次攀岩计划"}
          </h3>
          {gymName && !showCityPicker && (
            <p className="mt-1 text-xs text-ink-500">岩馆：{gymName}</p>
          )}
        </div>
      )}

      {showCityPicker && (
        <GymCityPicker
          city={city}
          gymId={gymId}
          onCityChange={setCity}
          onGymChange={setGymId}
        />
      )}

      <div>
        <span className="text-xs text-ink-600">日期</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {DATE_SHORTCUTS.map((s) => (
            <button
              key={s.offset}
              type="button"
              className={clsx(
                "rounded-lg border px-3 py-1.5 text-xs",
                planDate === planDateOffset(s.offset)
                  ? "border-ink-900 bg-ink-900 text-white"
                  : "border-ink-300 bg-white text-ink-700"
              )}
              onClick={() => setPlanDate(planDateOffset(s.offset))}
            >
              {s.label}
            </button>
          ))}
        </div>
        <input
          type="date"
          className="input mt-2 w-full py-1.5 text-sm"
          value={planDate}
          min={planDateOffset(0)}
          max={maxPlanDateOffset(28)}
          onChange={(e) => setPlanDate(e.target.value)}
          required
        />
      </div>

      <div>
        <span className="text-xs text-ink-600">到馆时段</span>
        <div className="mt-2 flex flex-col gap-2">
          {PLAN_TIME_SLOTS.map((s) => (
            <button
              key={s.value}
              type="button"
              className={clsx(
                "rounded-lg border px-3 py-2 text-left text-xs",
                timeSlot === s.value
                  ? "border-ink-900 bg-ink-900 text-white"
                  : "border-ink-300 bg-white text-ink-700"
              )}
              onClick={() => setTimeSlot(s.value)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <label className="block text-xs text-ink-600">
        备注（可选）
        <textarea
          className="input mt-1 w-full py-2 text-sm"
          rows={2}
          maxLength={140}
          placeholder="例如：想攀 V4–V5，求带"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>

      <button
        type="button"
        className="text-xs text-ink-500 underline"
        onClick={() => setShowAdvanced((v) => !v)}
      >
        {showAdvanced ? "收起可见性设置" : "可见性设置（默认公开）"}
      </button>

      {showAdvanced && (
        <div className="space-y-2 rounded-lg border border-ink-200 bg-ink-50 p-3">
          {VISIBILITY_OPTIONS.map((opt) => (
            <label key={opt.value} className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="radio"
                name="visibility"
                checked={visibility === opt.value}
                onChange={() => setVisibility(opt.value)}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium text-ink-900">{opt.label}</span>
                <span className="ml-1 text-ink-500">· {opt.hint}</span>
              </span>
            </label>
          ))}
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="btn btn-primary text-xs"
          disabled={saveMut.isPending}
        >
          {saveMut.isPending ? "保存中…" : existing ? "保存修改" : "发布计划"}
        </button>
        {onCancel && (
          <button type="button" className="btn text-xs" onClick={onCancel}>
            取消
          </button>
        )}
      </div>
    </form>
  );
}
