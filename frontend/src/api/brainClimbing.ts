import { api } from "./client";
import type {
  BetaVoteChoice,
  BetaVoteOut,
  BrainConsensus,
  BrainSolutionListResponse,
  BrainStep,
  PuzzleDetail,
  PuzzleListResponse,
} from "../types";

export async function fetchPuzzles(params: {
  page?: number;
  pageSize?: number;
  city?: string;
  gymId?: string;
  difficulty?: string;
  unsolvedOnly?: boolean;
  retiredOnly?: boolean;
}): Promise<PuzzleListResponse> {
  const { data } = await api.get<PuzzleListResponse>("/puzzles", {
    params: {
      page: params.page ?? 1,
      page_size: params.pageSize ?? 20,
      city: params.city || undefined,
      gym_id: params.gymId || undefined,
      difficulty: params.difficulty || undefined,
      unsolved_only: params.unsolvedOnly || undefined,
      retired_only: params.retiredOnly || undefined,
    },
  });
  return data;
}

export async function fetchPuzzle(routeId: string): Promise<PuzzleDetail> {
  const { data } = await api.get<PuzzleDetail>(`/puzzles/${routeId}`);
  return data;
}

/** 提交解法并直接拿到揭晓数据，避免揭晓动画卡在第二次请求的延迟上 */
export async function submitSolution(
  routeId: string,
  moves: BrainStep[],
  durationMs?: number,
  replaceSolutionId?: string,
): Promise<BrainConsensus> {
  const { data } = await api.post<BrainConsensus>(`/puzzles/${routeId}/solutions`, {
    moves,
    duration_ms: durationMs,
    ...(replaceSolutionId ? { replace_solution_id: replaceSolutionId } : {}),
  });
  return data;
}

export type SlotsFullDetail = {
  code: "slots_full";
  message: string;
  slots: { id: string; move_count: number; created_at: string | null }[];
};

function asSlotsFullDetail(value: unknown): SlotsFullDetail | null {
  if (!value || typeof value !== "object") return null;
  const parsed = value as Partial<SlotsFullDetail>;
  if (parsed.code !== "slots_full" || !Array.isArray(parsed.slots)) return null;
  return {
    code: "slots_full",
    message:
      typeof parsed.message === "string" && parsed.message.trim()
        ? parsed.message
        : "每人每题最多保留 3 套解法",
    slots: parsed.slots,
  };
}

/** 解析交卷 409 slots_full（detail 可能是 JSON 字符串或已解析对象） */
export function parseSlotsFullError(err: unknown): SlotsFullDetail | null {
  const e = err as { status?: number; detail?: unknown } | null;
  if (!e || e.status !== 409) return null;
  if (typeof e.detail === "object") return asSlotsFullDetail(e.detail);
  if (typeof e.detail !== "string") return null;
  const raw = e.detail.trim();
  if (!raw.startsWith("{")) return null;
  try {
    return asSlotsFullDetail(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function fetchConsensus(routeId: string): Promise<BrainConsensus> {
  const { data } = await api.get<BrainConsensus>(`/puzzles/${routeId}/consensus`);
  return data;
}

export type BrainSolutionSort =
  | "recent"
  | "feasibility"
  | "stability"
  | "intensity"
  | "intensity_asc"
  | "moves";

export async function fetchPuzzleSolutions(
  routeId: string,
  page = 1,
  pageSize = 20,
  sort: BrainSolutionSort = "recent",
): Promise<BrainSolutionListResponse> {
  const { data } = await api.get<BrainSolutionListResponse>(`/puzzles/${routeId}/solutions`, {
    params: { page, page_size: pageSize, sort },
  });
  return data;
}

export async function upsertBrainSolutionVote(
  routeId: string,
  solutionId: string,
  vote: BetaVoteChoice | null,
): Promise<BetaVoteOut> {
  const { data } = await api.put<BetaVoteOut>(
    `/puzzles/${routeId}/solutions/${solutionId}/vote`,
    { vote },
  );
  return data;
}

export async function fetchDailyPuzzle(): Promise<PuzzleDetail> {
  const { data } = await api.get<PuzzleDetail>("/puzzles/daily");
  return data;
}

export type ContributorStats = {
  puzzle_count: number;
  solved_by_others_count: number;
  top_puzzles: {
    route_id: string;
    title?: string | null;
    difficulty: string;
    image_thumb_url?: string | null;
    solution_count: number;
  }[];
};

export async function fetchMyContributions(): Promise<ContributorStats> {
  const { data } = await api.get<ContributorStats>("/puzzles/my-contributions");
  return data;
}
