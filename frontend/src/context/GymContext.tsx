import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useQuery } from "@tanstack/react-query";
import { getGym } from "../api/gyms";
import { useAuth } from "../auth/AuthContext";
import type { GymOut } from "../types";
import {
  clearBrowseLastGymId,
  readBrowseLastGymId,
  readBrowseLastLocation,
  saveBrowseLastLocation,
} from "../utils/browseLocation";

interface GymContextValue {
  currentGymId: string | null;
  currentGym: GymOut | null;
  resolving: boolean;
  setCurrentGym: (gym: GymOut) => Promise<void>;
  setCurrentGymId: (gymId: string, city?: string) => void;
  clearCurrentGym: () => void;
  /** 递增时通知线路页打开岩馆选择器（顶栏芯片） */
  gymPickerNonce: number;
  openGymPicker: () => void;
}

const GymContext = createContext<GymContextValue | undefined>(undefined);

/** 线路 Tab 默认岩馆：上次用户选择的岩馆；无记录则为 null（展示全部） */
function resolveInitialGymId(): string | null {
  return readBrowseLastGymId();
}

export function GymProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [gymId, setGymId] = useState<string | null>(null);
  const [bootstrapped, setBootstrapped] = useState(false);
  const [gymPickerNonce, setGymPickerNonce] = useState(0);
  const openGymPicker = useCallback(() => setGymPickerNonce((n) => n + 1), []);

  useEffect(() => {
    setGymId(resolveInitialGymId());
    setBootstrapped(true);
  }, [user]);

  const gymQuery = useQuery({
    queryKey: ["gym", gymId],
    queryFn: () => getGym(gymId!),
    enabled: !!gymId,
    staleTime: 120_000,
  });

  const setCurrentGymId = useCallback((id: string, city?: string) => {
    const trimmed = id.trim();
    setGymId(trimmed || null);
    if (trimmed && city?.trim()) {
      saveBrowseLastLocation({ city: city.trim(), gym_id: trimmed });
    }
  }, []);

  const setCurrentGym = useCallback(
    async (gym: GymOut) => {
      setGymId(gym.id);
      saveBrowseLastLocation({ city: gym.city, gym_id: gym.id });
    },
    [],
  );

  const clearCurrentGym = useCallback(() => {
    setGymId(null);
    clearBrowseLastGymId();
  }, []);

  const resolving = !bootstrapped || (!!gymId && gymQuery.isLoading && !gymQuery.data);

  const value = useMemo<GymContextValue>(
    () => ({
      currentGymId: gymId,
      currentGym: gymQuery.data ?? null,
      resolving,
      setCurrentGym,
      setCurrentGymId,
      clearCurrentGym,
      gymPickerNonce,
      openGymPicker,
    }),
    [
      gymId,
      gymQuery.data,
      resolving,
      setCurrentGym,
      setCurrentGymId,
      clearCurrentGym,
      gymPickerNonce,
      openGymPicker,
    ],
  );

  return <GymContext.Provider value={value}>{children}</GymContext.Provider>;
}

export function useGymContext(): GymContextValue {
  const ctx = useContext(GymContext);
  if (!ctx) {
    throw new Error("useGymContext must be used within GymProvider");
  }
  return ctx;
}
