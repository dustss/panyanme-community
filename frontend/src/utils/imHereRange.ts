/** 与 backend/app/checkin_config.py 同步 */
export const IM_HERE_MAX_DISTANCE_M = 1000;
export const IM_HERE_MAX_DRIVING_DURATION_S = 300;

export function isWithinImHereRange(opts: {
  distanceM?: number | null;
  drivingDurationS?: number | null;
}): boolean {
  const { distanceM, drivingDurationS } = opts;
  if (distanceM != null && distanceM <= IM_HERE_MAX_DISTANCE_M) return true;
  if (
    drivingDurationS != null &&
    drivingDurationS > 0 &&
    drivingDurationS <= IM_HERE_MAX_DRIVING_DURATION_S
  ) {
    return true;
  }
  return false;
}
