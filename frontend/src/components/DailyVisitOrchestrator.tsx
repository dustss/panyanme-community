/** Opening the app must never acquire device location.
 * Nearby gyms, navigation and check-in expose their own explicit user actions.
 */
export function DailyVisitOrchestrator() {
  return null;
}
