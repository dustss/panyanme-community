import { useCallback, useEffect, useRef, useState } from "react";
import { loadBaiduMap } from "../utils/loadBaiduMap";
import { normalizeCityFromBaidu } from "../utils/normalizeCityFromBaidu";

export interface GymPlacePick {
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
}

interface PoiRow {
  title: string;
  address: string;
  city: string;
  lng: number;
  lat: number;
}

interface Props {
  ak: string;
  onPick: (p: GymPlacePick) => void;
}

/** 地图选点：关键词检索 POI，点击结果回填岩馆名称、地址、经纬度与城市。 */
export function BaiduGymPlacePicker({ ak, onPick }: Props) {
  const mapElRef = useRef<HTMLDivElement>(null);
  const localRef = useRef<{ search: (q: string) => void; getStatus: () => number } | null>(null);
  const [keyword, setKeyword] = useState("");
  const [pois, setPois] = useState<PoiRow[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    let disposed = false;
    if (!mapElRef.current || !ak.trim()) return;

    (async () => {
      try {
        await loadBaiduMap(ak.trim());
        if (disposed || !mapElRef.current) return;
        const BMap = window.BMap;
        if (!BMap) {
          setLoadErr("百度地图脚本未注入 BMap");
          return;
        }
        const map = new BMap.Map(mapElRef.current);
        map.centerAndZoom(new BMap.Point(121.4737, 31.2304), 11);
        map.enableScrollWheelZoom(true);

        const local = new BMap.LocalSearch(map, {
          renderOptions: { map, autoViewport: true, selectFirstResult: false },
          onSearchComplete: (results) => {
            const ok =
              local.getStatus() === 0 ||
              (typeof window.BMAP_STATUS_SUCCESS === "number" &&
                local.getStatus() === window.BMAP_STATUS_SUCCESS);
            if (!ok) {
              setPois([]);
              setHint("未检索到结果，请换关键词或缩小范围");
              return;
            }
            if (typeof results.getPoi !== "function") {
              setPois([]);
              setHint("检索结果格式异常，请重试");
              return;
            }
            const n =
              typeof results.getCurrentNumPois === "function"
                ? results.getCurrentNumPois()
                : typeof results.getNumPois === "function"
                  ? results.getNumPois()
                  : 0;
            const list: PoiRow[] = [];
            for (let i = 0; i < n; i++) {
              const poi = results.getPoi(i);
              const pt = poi.point;
              if (!pt) continue;
              list.push({
                title: poi.title || "",
                address: poi.address || "",
                city: poi.city || "",
                lng: pt.lng,
                lat: pt.lat,
              });
            }
            setPois(list);
            setHint(list.length ? `共 ${list.length} 条，点击一条填入表单` : "无 POI，请换关键词");
          },
        });
        localRef.current = local;
      } catch {
        if (!disposed) setLoadErr("百度地图加载失败：请检查 AK、HTTPS 与百度控制台「HTTP 引用」白名单");
      }
    })();

    return () => {
      disposed = true;
      localRef.current = null;
      if (mapElRef.current) mapElRef.current.innerHTML = "";
    };
  }, [ak]);

  const runSearch = useCallback(() => {
    const q = keyword.trim();
    if (!q) {
      setHint("请输入检索词");
      return;
    }
    const local = localRef.current;
    if (!local?.search) {
      setHint("地图尚未就绪，请稍候再试");
      return;
    }
    setHint("检索中…");
    local.search(q);
  }, [keyword]);

  const pickRow = useCallback(
    (row: PoiRow) => {
      const city = normalizeCityFromBaidu(row.city, row.address);
      onPick({
        name: row.title,
        address: row.address,
        city,
        latitude: row.lat,
        longitude: row.lng,
      });
      setHint(
        city
          ? "已填入表单，可修改岩馆名称、城市、描述等字段。"
          : "已填入名称与地址；未能自动识别城市，请手动填写「城市」。",
      );
    },
    [onPick],
  );

  return (
    <div className="rounded-lg border border-ink-200 bg-ink-50/80 p-3 space-y-2">
      <div className="text-xs font-semibold text-ink-800">地图检索（百度）</div>
      <p className="text-[11px] leading-relaxed text-ink-600">
        在检索框输入岩馆名或商圈等关键词，在结果中点选一条：将填入岩馆名称、详细地址、城市与经纬度（BD-09）。新建岩馆时名称仅能通过此处点选，不可在表单里手输。
      </p>
      {loadErr && (
        <div className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-[11px] text-amber-900">
          {loadErr}
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="input flex-1 text-sm"
          placeholder="例如：岩馆名、商场名、路名"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              runSearch();
            }
          }}
        />
        <button type="button" className="btn shrink-0 text-sm" onClick={runSearch}>
          搜索
        </button>
      </div>
      <div
        ref={mapElRef}
        className="h-[220px] w-full overflow-hidden rounded-md border border-ink-200 bg-ink-100"
        aria-label="百度地图"
      />
      {hint && <p className="text-[11px] text-ink-600">{hint}</p>}
      {pois.length > 0 && (
        <ul className="max-h-40 space-y-1 overflow-y-auto text-left">
          {pois.map((row, idx) => (
            <li key={`${row.title}-${row.lng}-${idx}`}>
              <button
                type="button"
                className="w-full rounded border border-ink-200 bg-white px-2 py-1.5 text-left text-[11px] leading-snug hover:border-ink-400"
                onClick={() => pickRow(row)}
              >
                <span className="font-medium text-ink-900">{row.title}</span>
                {row.address ? (
                  <span className="mt-0.5 block text-ink-600">{row.address}</span>
                ) : null}
                {row.city ? <span className="mt-0.5 block text-ink-500">{row.city}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
