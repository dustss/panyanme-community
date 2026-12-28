import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import clsx from "clsx";
import { createClimbingPlanRule, updateClimbingPlanRule } from "../api/climbingPlans";
import { describeApiFailure } from "../api/client";
import { GymCityPicker } from "./GymCityPicker";
import type { ClimbingPlanRuleOut, PlanTimeSlot, PlanVisibility } from "../types";
import { PLAN_TIME_SLOTS, VISIBILITY_OPTIONS, WEEKDAYS } from "./climbingPlanConstants";

interface Props {
  existing?: ClimbingPlanRuleOut | null;
  onSuccess?: () => void;
  onCancel?: () => void;
}

export function ClimbingPlanRuleForm({ existing, onSuccess, onCancel }: Props) {
  const [city, setCity] = useState(existing?.gym?.city ?? "");
  const [gymId, setGymId] = useState(existing?.gym_id ?? "");
  const [weekday, setWeekday] = useState(existing?.weekday ?? 1);
  const [timeSlot, setTimeSlot] = useState<PlanTimeSlot>(
    existing?.time_slot ?? "slot_1300_1530"
  );
  const [note, setNote] = useState(existing?.note ?? "");
  const [visibility, setVisibility] = useState<PlanVisibility>(
    existing?.visibility ?? "public"
  );
  const [weeksAhead, setWeeksAhead] = useState(existing?.weeks_ahead ?? 4);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveMut = useMutation({
    mutationFn: async () => {
      if (!gymId) throw new Error("请选择岩馆");
      if (existing) {
        return updateClimbingPlanRule(existing.id, {
          gym_id: gymId,
          weekday,
          time_slot: timeSlot,
          note: note.trim() || null,
          visibility,
          weeks_ahead: weeksAhead,
        });
      }
      return createClimbingPlanRule({
        gym_id: gymId,
        weekday,
        time_slot: timeSlot,
        note: note.trim() || null,
        visibility,
        weeks_ahead: weeksAhead,
      });
    },
    onSuccess: () => {
      setError(null);
      onSuccess?.();
    },
    onError: (e) => setError(describeApiFailure(e, "保存失败")),
  });

  return (
    <form
      className="space-y-4 rounded-xl border border-ink-200 bg-white p-4"
      onSubmit={(e) => {
        e.preventDefault();
        saveMut.mutate();
      }}
    >
      <h3 className="text-sm font-semibold text-ink-900">
        {existing ? "编辑重复规则" : "新增重复规则"}
      </h3>
      <p className="text-xs text-ink-500">
        系统将自动生成未来 {weeksAhead} 周内、每周固定时段的攀爬计划
      </p>

      <GymCityPicker
        city={city}
        gymId={gymId}
        onCityChange={setCity}
        onGymChange={setGymId}
      />

      <div>
        <span className="text-xs text-ink-600">每周</span>
        <div className="mt-2 flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => (
            <button
              key={d.value}
              type="button"
              className={clsx(
                "rounded-lg border px-3 py-1.5 text-xs",
                weekday === d.value
                  ? "border-ink-900 bg-ink-900 text-white"
                  : "border-ink-300 bg-white text-ink-700"
              )}
              onClick={() => setWeekday(d.value)}
            >
              {d.label}
            </button>
          ))}
        </div>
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
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>

      <label className="block text-xs text-ink-600">
        生成未来
        <select
          className="input mt-1 w-full py-1.5 text-sm"
          value={weeksAhead}
          onChange={(e) => setWeeksAhead(Number(e.target.value))}
        >
          {[2, 3, 4, 6, 8].map((w) => (
            <option key={w} value={w}>
              {w} 周
            </option>
          ))}
        </select>
      </label>

      <button
        type="button"
        className="text-xs text-ink-500 underline"
        onClick={() => setShowAdvanced((v) => !v)}
      >
        {showAdvanced ? "收起可见性" : "可见性（默认公开）"}
      </button>
      {showAdvanced && (
        <div className="space-y-2 rounded-lg border border-ink-200 bg-ink-50 p-3">
          {VISIBILITY_OPTIONS.map((opt) => (
            <label key={opt.value} className="flex cursor-pointer items-start gap-2 text-xs">
              <input
                type="radio"
                checked={visibility === opt.value}
                onChange={() => setVisibility(opt.value)}
                className="mt-0.5"
              />
              <span>
                <span className="font-medium">{opt.label}</span>
                <span className="ml-1 text-ink-500">· {opt.hint}</span>
              </span>
            </label>
          ))}
        </div>
      )}

      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary text-xs" disabled={saveMut.isPending}>
          {saveMut.isPending ? "保存中…" : existing ? "保存规则" : "创建规则"}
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
