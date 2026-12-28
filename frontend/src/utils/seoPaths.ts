import type { Difficulty, GymBrief, GymOut, RouteDetail, RouteListItem } from "../types";

const UUID_PREFIX_RE =
  /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:-.+)?$/i;

const DIFFICULTY_TO_SLUG: Record<Difficulty, string> = {
  V0: "v0",
  V1: "v1",
  V2: "v2",
  V3: "v3",
  V4: "v4",
  V5: "v5",
  V6: "v6",
  V7: "v7",
  "V8+": "v8-plus",
};

const SLUG_TO_DIFFICULTY = Object.fromEntries(
  Object.entries(DIFFICULTY_TO_SLUG).map(([difficulty, slug]) => [slug, difficulty as Difficulty]),
) as Record<string, Difficulty>;

function trimHyphen(text: string): string {
  return text.replace(/^-+|-+$/g, "");
}

export function slugifySegment(text: string): string {
  const normalized = text
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(/[+]/g, " plus ")
    .replace(/['".,!?()[\]{}:;/\\|@#$%^&*~`]/g, " ")
    .replace(/\s+/g, "-")
    .replace(/[^\p{Letter}\p{Number}-]+/gu, "-");
  const slug = trimHyphen(normalized).replace(/-{2,}/g, "-");
  return slug || "page";
}

export function citySlug(city: string): string {
  return slugifySegment(city);
}

export function cityPath(city: string): string {
  return `/city/${encodeURIComponent(citySlug(city))}`;
}

export function cityGymsPath(city: string): string {
  return `${cityPath(city)}/gyms`;
}

export function difficultySlug(difficulty: Difficulty): string {
  return DIFFICULTY_TO_SLUG[difficulty];
}

export function difficultyPath(difficulty: Difficulty): string {
  return `/difficulty/${difficultySlug(difficulty)}`;
}

export function parseDifficultySlug(slug: string | undefined): Difficulty | null {
  if (!slug) return null;
  return SLUG_TO_DIFFICULTY[slug.toLowerCase()] ?? null;
}

export function beginnerFriendlyPath(): string {
  return "/beginner-friendly";
}

export function guidesIndexPath(): string {
  return "/guides";
}

export function guidePath(slug: string): string {
  return `/guides/${encodeURIComponent(slug)}`;
}

export function gymPath(gym: Pick<GymBrief, "id" | "name">): string {
  return `/gyms/${gym.id}-${encodeURIComponent(slugifySegment(gym.name))}`;
}

export function routePath(
  route: Pick<RouteListItem, "id" | "title" | "difficulty" | "gym"> | Pick<RouteDetail, "id" | "title" | "difficulty" | "gym">,
): string {
  const title = route.title?.trim() || `${route.gym.name}-${route.difficulty}`;
  return `/routes/${route.id}-${encodeURIComponent(slugifySegment(title))}`;
}

export function extractUuidPrefix(ref: string | undefined): string | null {
  if (!ref) return null;
  const raw = decodeURIComponent(ref).trim();
  if (!raw) return null;
  const matched = raw.match(UUID_PREFIX_RE);
  if (matched) return matched[1];
  return UUID_PREFIX_RE.test(raw) ? raw : null;
}

export function cityFromSlug(cities: string[], slug: string | undefined): string | null {
  if (!slug) return null;
  const decoded = decodeURIComponent(slug).trim();
  if (!decoded) return null;
  const exact = cities.find((city) => city === decoded);
  if (exact) return exact;
  const matched = cities.find((city) => citySlug(city) === decoded.toLowerCase());
  return matched ?? null;
}

export function describeDifficulty(difficulty: Difficulty): string {
  return difficulty === "V8+" ? "V8+" : difficulty;
}

export function gymAddressSummary(gym: Pick<GymOut, "city" | "address">): string {
  return [gym.city, gym.address].filter(Boolean).join(" · ");
}
