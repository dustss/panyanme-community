export const XP_TOAST_EVENT = "indoorclimbing:xptoast";

export function emitXpToast(text: string): void {
  window.dispatchEvent(new CustomEvent(XP_TOAST_EVENT, { detail: { text } }));
}
