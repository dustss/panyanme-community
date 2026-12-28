import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createGym, deleteGym, listCities, updateGym, type GymInput } from "../../api/gyms";
import type { GymOut } from "../../types";
import { useAuth } from "../../auth/AuthContext";
import { syncOnboardingAfterAction } from "../../utils/onboardingSync";
import { BaiduGymPlacePicker, type GymPlacePick } from "../BaiduGymPlacePicker";
import { resolveBaiduMapAk } from "../../utils/resolveBaiduMapAk";

interface Props {
  initial?: GymOut;
  /** 仅新建：成功后调用且不跳转首页（用于岩馆管理页留在当前页） */
  onCreated?: (gym: GymOut) => void;
}

export function GymForm({ initial, onCreated }: Props) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { refreshMe } = useAuth();
  const isEdit = !!initial;

  const [form, setForm] = useState<GymInput>({
    name: initial?.name || "",
    city: initial?.city || "",
    description: initial?.description || "",
    latitude: initial?.latitude ? Number(initial.latitude) : null,
    longitude: initial?.longitude ? Number(initial.longitude) : null,
    address: initial?.address || "",
    route_reset_cycle_days: initial?.route_reset_cycle_days || 30,
  });
  /** 新建：须至少一次从百度地图点选 POI，才允许提交（坐标来自地图，名称可在选点后修改）。 */
  const [mapPicked, setMapPicked] = useState(!!initial);
  const [error, setError] = useState<string | null>(null);

  const citySuggestions = useQuery({ queryKey: ["cities"], queryFn: listCities });
  const suggestedCities = useMemo(() => citySuggestions.data ?? [], [citySuggestions.data]);

  const baiduAk = resolveBaiduMapAk();

  const onBaiduPick = useCallback((p: GymPlacePick) => {
    setMapPicked(true);
    setForm((prev) => ({
      ...prev,
      name: p.name,
      address: p.address || "",
      city: p.city,
      latitude: p.latitude,
      longitude: p.longitude,
    }));
    setError(p.city ? null : "已从地图填入名称与地址；未能自动识别城市，请手动填写「城市」。");
  }, []);

  const save = useMutation({
    mutationFn: async () => {
      const payload: GymInput = {
        ...form,
        description: form.description?.trim() || null,
        address: form.address?.trim() || null,
        latitude: form.latitude || null,
        longitude: form.longitude || null,
      };
      if (isEdit && initial) {
        return updateGym(initial.id, payload);
      }
      return createGym(payload);
    },
    onSuccess: async (gym) => {
      qc.invalidateQueries({ queryKey: ["cities"] });
      qc.invalidateQueries({ queryKey: ["gyms"] });
      qc.invalidateQueries({ queryKey: ["my-gyms"] });
      qc.invalidateQueries({ queryKey: ["manage-gyms"] });
      if (!isEdit) {
        await syncOnboardingAfterAction(qc, refreshMe, gym.xp_award);
      }
      if (!isEdit && onCreated) {
        onCreated(gym);
        return;
      }
      nav(`/?city=${encodeURIComponent(gym.city)}&gym_id=${gym.id}`);
    },
    onError: (e: any) => setError(e?.detail || "提交失败"),
  });

  const remove = useMutation({
    mutationFn: () => deleteGym(initial!.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["cities"] });
      qc.invalidateQueries({ queryKey: ["gyms"] });
      qc.invalidateQueries({ queryKey: ["my-gyms"] });
      qc.invalidateQueries({ queryKey: ["manage-gyms"] });
      nav("/");
    },
    onError: (e: any) => setError(e?.detail || "删除失败"),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!isEdit) {
      if (!baiduAk.trim()) {
        setError("未配置百度地图，无法创建岩馆。请联系管理员配置 VITE_BAIDU_MAP_AK。");
        return;
      }
      if (!mapPicked || form.latitude == null || form.longitude == null) {
        setError("请先通过上方百度地图检索，并在结果中点选一条地点；坐标须来自地图选点。");
        return;
      }
    }
    if (!form.name.trim() || !form.city.trim()) {
      setError("岩馆名称与城市为必填项");
      return;
    }
    save.mutate();
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {baiduAk && <BaiduGymPlacePicker ak={baiduAk} onPick={onBaiduPick} />}
      {!isEdit && !baiduAk && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          当前域名未配置百度地图 AK，无法在此环境创建岩馆。
        </div>
      )}

      <div>
        <label className="label">岩馆名称 *</label>
        <input
          value={form.name}
          onChange={(e) => {
            if (isEdit || mapPicked) setForm({ ...form, name: e.target.value });
          }}
          readOnly={!isEdit && !mapPicked}
          className={`input ${!isEdit && !mapPicked ? "bg-ink-100 text-ink-700" : ""}`}
          required
          maxLength={128}
          placeholder={
            isEdit ? undefined : mapPicked ? "可修改地图填入的名称" : "请从上方百度地图检索并在结果中点选一条"
          }
          title={!isEdit && !mapPicked ? "请先在地图结果中点选地点，再可编辑名称" : undefined}
        />
        <p className="mt-1 text-[11px] text-ink-500">
          {!isEdit
            ? mapPicked
              ? "名称已由地图填入，可按需修改；与已有馆同名或同坐标将无法创建。"
              : "请先在地图结果中点选地点，再填写或修改名称。"
            : "修改名称或地图坐标时，不得与系统中已有岩馆重复。"}
        </p>
      </div>
      <div>
        <label className="label">城市 *</label>
        <input
          value={form.city}
          onChange={(e) => setForm({ ...form, city: e.target.value })}
          className="input"
          required
          maxLength={64}
          list="gym-city-suggestions"
          placeholder="可从地图自动填入，或手动输入任意城市名"
        />
        <datalist id="gym-city-suggestions">
          {suggestedCities.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
        {citySuggestions.isError && (
          <p className="mt-1 text-[11px] text-amber-700">已有城市建议加载失败，仍可手动输入城市名。</p>
        )}
      </div>
      <div>
        <label className="label">详细地址（可选）</label>
        <input
          value={form.address || ""}
          onChange={(e) => setForm({ ...form, address: e.target.value })}
          className="input"
          maxLength={255}
        />
      </div>
      <div>
        <label className="label">换线周期 *</label>
        <select
          value={form.route_reset_cycle_days}
          onChange={(e) =>
            setForm({
              ...form,
              route_reset_cycle_days: Number(e.target.value) as
                | 15
                | 30
                | 45
                | 60
                | 90,
            })
          }
          className="input"
          required
        >
          <option value={15}>15 天</option>
          <option value={30}>30 天</option>
          <option value={45}>45 天</option>
          <option value={60}>60 天</option>
          <option value={90}>90 天</option>
        </select>
      </div>
      {!isEdit && mapPicked && form.longitude != null && form.latitude != null ? (
        <div className="rounded-md border border-ink-200 bg-ink-50/80 px-3 py-2 text-[11px] text-ink-700">
          <span className="font-medium text-ink-800">地图选点坐标（BD-09）</span>
          <span className="ml-2 font-mono">
            {Number(form.longitude).toFixed(6)}, {Number(form.latitude).toFixed(6)}
          </span>
        </div>
      ) : null}
      {isEdit ? (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">经度（可选）</label>
            <input
              type="number"
              step="0.000001"
              value={form.longitude ?? ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  longitude: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className="input"
            />
            {baiduAk && (form.longitude != null || form.latitude != null) ? (
              <p className="mt-0.5 text-[10px] text-ink-500">若由百度地图填入，为 BD-09 坐标系</p>
            ) : null}
          </div>
          <div>
            <label className="label">纬度（可选）</label>
            <input
              type="number"
              step="0.000001"
              value={form.latitude ?? ""}
              onChange={(e) =>
                setForm({
                  ...form,
                  latitude: e.target.value === "" ? null : Number(e.target.value),
                })
              }
              className="input"
            />
          </div>
        </div>
      ) : null}
      <div>
        <label className="label">描述（可选）</label>
        <textarea
          value={form.description || ""}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          className="input min-h-[120px]"
          maxLength={2000}
          placeholder="例如：场馆区域 / 角度 / 特色 / 营业时间"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-2 border-t border-ink-200 bg-white px-4 py-3 safe-bottom md:static md:mx-0 md:border-0 md:bg-transparent md:px-0">
        <div>
          {isEdit && (
            <button
              type="button"
              onClick={() => {
                if (window.confirm("确定删除此岩馆？只有不存在线路的岩馆可删")) remove.mutate();
              }}
              className="btn btn-danger"
            >
              删除岩馆
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => nav(-1)} className="btn">
            取消
          </button>
          <button
            type="submit"
            disabled={save.isPending || (!isEdit && !baiduAk.trim())}
            className="btn btn-primary"
          >
            {save.isPending ? "提交中…" : isEdit ? "保存修改" : "创建岩馆"}
          </button>
        </div>
      </div>
    </form>
  );
}
