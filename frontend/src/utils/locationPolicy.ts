/** Only the hall's explicit map link opts in; restoring an old gym URL does not. */
export function isClimbingMapEntry(): boolean {
  if (typeof window === "undefined") return false;
  const { pathname, search } = window.location;
  if (pathname !== "/gyms" && pathname !== "/nearby-gyms") return false;
  return /^(embedded|standalone)$/.test(
    new URLSearchParams(search).get("partyMap") ?? ""
  );
}

/** Keep games, login and the rest of the mini-program free of location requests. */
export function isLocationDisabled(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname;
  if (/^\/party(?:\/|$)/.test(path) || /^\/mp-bootstrap(?:\/|$)/.test(path)) {
    return true;
  }
  const miniProgram = window.__wxjs_environment === "miniprogram" ||
    /\bminiProgram\b/i.test(navigator.userAgent) ||
    new URLSearchParams(window.location.search).has("mp_shell");
  return miniProgram && !isClimbingMapEntry();
}
