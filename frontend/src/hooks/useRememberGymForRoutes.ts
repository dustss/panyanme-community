import { useCallback } from "react";
import { getGym } from "../api/gyms";
import { useGymContext } from "../context/GymContext";

/** 关注/打卡后记住为线路页默认岩馆（写入本地与 GymContext） */
export function useRememberGymForRoutes() {
  const { setCurrentGym } = useGymContext();

  return useCallback(
    async (gymId: string) => {
      const gym = await getGym(gymId);
      await setCurrentGym(gym);
    },
    [setCurrentGym],
  );
}
