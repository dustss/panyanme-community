import { useCallback, useEffect, useRef, useState } from "react";
import { loadBaiduMap } from "../utils/loadBaiduMap";

export interface PlaceLocationPick {
  keyword: string;
  label: string;
  latitude: number;
  longitude: number;
}

export interface SelectedPlaceDisplay {
  label: string;
  source: "gps" | "manual";
}

interface Props {
  ak: string;
  keyword: string;
  onKeywordChange: (value: string) => void;
  selectedLocation: SelectedPlaceDisplay | null;
  onPick: (pick: PlaceLocationPick) => void;
  disabled?: boolean;
}

/** 百度 LocalSearch 地名检索，供用户手动选点（BD-09 坐标）。 */
export function BaiduPlaceLocationSearch({
  ak,
  keyword,
  onKeywordChange,
  selectedLocation,
  onPick,
  disabled,
}: Props) {
  const mapElRef = useRef<HTMLDivElement>(null);
  const localRef = useRef<{ search: (q: string) => void; getStatus: () => number } | null>(
    null
  );
  const [pois, setPois] = useState<PoiRow[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  interface PoiRow {
    title: string;
    address: string;
    lat: number;
    lng: number;
  }

  useEffect(() => {
    let disposed = false;
    if (!ak.trim() || !mapElRef.current) return;

    (async () => {
      try {
        await loadBaiduMap(ak.trim());
        if (disposed || !mapElRef.current) return;
        const BMap = window.BMap;
        if (!BMap) {
          setLoadErr("百度地图脚本未就绪");
          return;
        }
        const map = new BMap.Map(mapElRef.current);
        map.centerAndZoom(new BMap.Point(116.404, 39.915), 11);

        const local = new BMap.LocalSearch(map, {
          renderOptions: { map, autoViewport: false, selectFirstResult: false },
          onSearchComplete: (results) => {
            const ok =
              local.getStatus() === 0 ||
              (typeof window.BMAP_STATUS_SUCCESS === "number" &&
                local.getStatus() === window.BMAP_STATUS_SUCCESS);
            if (!ok) {
              setPois([]);
              setHint("未找到相关地点，请换关键词");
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
                lng: pt.lng,
                lat: pt.lat,
              });
            }
            setPois(list);
            setHint(list.length ? `共 ${list.length} 条，点选一条作为你的位置` : "无结果，请换关键词");
          },
        });
        localRef.current = local;
        setReady(true);
      } catch {
        if (!disposed) setLoadErr("百度地图加载失败，请检查网络或 AK 配置");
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
      setHint("请输入地名或地址");
      return;
    }
    if (!localRef.current?.search) {
      setHint(ready ? "检索未就绪，请稍候" : "地图加载中…");
      return;
    }
    setHint("检索中…");
    setPois([]);
    localRef.current.search(q);
  }, [keyword, ready]);

  const pickRow = useCallback(
    (row: PoiRow) => {
      const label = row.address ? `${row.title} · ${row.address}` : row.title;
      onPick({
        keyword: row.title,
        label,
        latitude: row.lat,
        longitude: row.lng,
      });
      setPois([]);
      setHint(null);
    },
    [onPick]
  );

  return (
    <div className="rounded-xl border border-ink-200 bg-white p-3 space-y-2">
      <div className="text-sm font-medium text-ink-800">选择你的位置</div>
      <p className="text-xs text-ink-500">
        可输入城市、商圈、地标或地址检索；也可点击下方按钮用 GPS 自动定位，结果会填入此处。
      </p>
      {loadErr && <p className="text-xs text-amber-800">{loadErr}</p>}
      <div className="flex gap-2">
        <input
          className="input flex-1 text-sm"
          placeholder="例如：陆家嘴、西湖文化广场、XX 路 100 号"
          value={keyword}
          disabled={disabled || !!loadErr}
          onChange={(e) => onKeywordChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              runSearch();
            }
          }}
        />
        <button
          type="button"
          className="btn shrink-0 text-sm"
          disabled={disabled || !!loadErr}
          onClick={runSearch}
        >
          搜索
        </button>
      </div>
      {selectedLocation && (
        <div className="rounded-lg border border-ink-100 bg-ink-50 px-3 py-2 text-xs">
          <span className="text-ink-500">当前位置</span>
          <span className="mx-1 text-ink-400">·</span>
          <span className="font-medium text-ink-900">{selectedLocation.label}</span>
          <span className="ml-1 text-ink-500">
            {selectedLocation.source === "gps" ? "（GPS 定位）" : "（地图选点）"}
          </span>
        </div>
      )}
      {hint && <p className="text-xs text-ink-600">{hint}</p>}
      {pois.length > 0 && (
        <ul className="max-h-36 space-y-1 overflow-y-auto">
          {pois.map((row, idx) => (
            <li key={`${row.title}-${row.lng}-${idx}`}>
              <button
                type="button"
                className="w-full rounded-lg border border-ink-200 bg-ink-50 px-2 py-2 text-left text-xs hover:border-ink-400"
                onClick={() => pickRow(row)}
              >
                <span className="font-medium text-ink-900">{row.title}</span>
                {row.address ? (
                  <span className="mt-0.5 block text-ink-600">{row.address}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div
        ref={mapElRef}
        className="pointer-events-none h-0 w-0 overflow-hidden"
        aria-hidden
      />
    </div>
  );
}
