import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { listCities, listGyms } from "../api/gyms";

interface Props {
  city: string;
  gymId: string;
  onCityChange: (city: string) => void;
  onGymChange: (gymId: string) => void;
  disabled?: boolean;
}

export function GymCityPicker({
  city,
  gymId,
  onCityChange,
  onGymChange,
  disabled = false,
}: Props) {
  const cities = useQuery({ queryKey: ["cities"], queryFn: listCities });
  const gyms = useQuery({
    queryKey: ["gyms", city],
    queryFn: () => listGyms(city || undefined),
    enabled: !!city,
  });

  useEffect(() => {
    if (!city && cities.data?.length) {
      onCityChange(cities.data[0]);
    }
  }, [cities.data, city, onCityChange]);

  useEffect(() => {
    if (!gyms.data?.length) return;
    if (!gymId || !gyms.data.some((g) => g.id === gymId)) {
      onGymChange(gyms.data[0].id);
    }
  }, [gyms.data, gymId, onGymChange]);

  const selectedGym = useMemo(
    () => gyms.data?.find((g) => g.id === gymId),
    [gyms.data, gymId]
  );

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block text-xs text-ink-600">
        城市
        <select
          className="input mt-1 w-full py-1.5 text-sm"
          value={city}
          disabled={disabled || cities.isLoading}
          onChange={(e) => onCityChange(e.target.value)}
        >
          {!city && <option value="">选择城市</option>}
          {(cities.data ?? []).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-xs text-ink-600">
        岩馆
        <select
          className="input mt-1 w-full py-1.5 text-sm"
          value={gymId}
          disabled={disabled || !city || gyms.isLoading}
          onChange={(e) => onGymChange(e.target.value)}
        >
          {!gymId && <option value="">选择岩馆</option>}
          {(gyms.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </label>
      {selectedGym?.address && (
        <p className="sm:col-span-2 text-xs text-ink-500">{selectedGym.address}</p>
      )}
    </div>
  );
}
