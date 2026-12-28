// 与 backend/app/schemas 字段一一对应（手工同步即可，MVP 暂不引入 OpenAPI 生成）
export type UserRole = "admin" | "uploader" | "normal";

export const DIFFICULTIES = [
  "V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8+",
] as const;
export type Difficulty = typeof DIFFICULTIES[number];

export const HOLDS_COLORS = [
  "red", "yellow", "orange", "green",
  "light_blue", "blue", "dark_blue",
  "purple", "pink",
  "black", "white", "gray",
] as const;
export type HoldsColor = typeof HOLDS_COLORS[number];

export const HOLDS_COLOR_LABELS: Record<HoldsColor, string> = {
  red: "红",
  yellow: "黄",
  orange: "橙",
  green: "绿",
  light_blue: "浅蓝",
  blue: "蓝",
  dark_blue: "深蓝",
  purple: "紫",
  pink: "粉",
  black: "黑",
  white: "白",
  gray: "灰",
};

export const HOLDS_COLOR_HEX: Record<HoldsColor, string> = {
  red: "#ef4444",
  yellow: "#eab308",
  orange: "#f97316",
  green: "#22c55e",
  light_blue: "#38bdf8",
  blue: "#3b82f6",
  dark_blue: "#1e3a8a",
  purple: "#a855f7",
  pink: "#ec4899",
  black: "#0f172a",
  white: "#ffffff",
  gray: "#94a3b8",
};

export type RouteStatus = "active" | "retired";

export interface UserBrief {
  id: string;
  username: string;
  nickname: string;
  avatar_url: string | null;
  level?: number;
  equipped_avatar_frame_key?: string | null;
  equipped_title_prefix_key?: string | null;
}

export interface XpAwardOut {
  granted: boolean;
  delta: number;
  total: number;
  old_level: number;
  new_level: number;
  leveled_up: boolean;
  new_cosmetic_keys: string[];
}

export interface UserOut extends UserBrief {
  role: UserRole;
  has_password?: boolean;
  bio: string | null;
  xp_total: number;
  unlocked_cosmetic_keys: string[];
  xp_in_current_level: number;
  xp_needed_to_next_level: number | null;
  onboarding_step: number;
  onboarding_completed: boolean;
  check_in_streak_days: number;
  /** 写操作（头像/资料）可能附带 */
  xp_award?: XpAwardOut | null;
}

export interface UserProfile extends UserBrief {
  bio: string | null;
  created_at: string;
  /** 标记「已完成」的线路条数（互动维度） */
  routes_completed_count: number;
  /** 尝试过的线路条数（try_count > 0） */
  routes_tried_count: number;
  /** 他人对该用户上传线路的尝试总次数（不含本人） */
  upload_likes_received_count: number;
  /** 上传并上架的线路条数 */
  routes_uploaded_count: number;
  /** 分享 Beta 的线路条数（文字或媒体，去重） */
  beta_shares_count: number;
  /** 近半年完攀 + 尝试活跃度 */
  completion_activity: UserCompletionActivityOut;
  /** 担任岩馆管理员的岩馆（公开） */
  administered_gyms: GymBrief[];
  level: number;
  xp_total: number;
  xp_in_current_level: number;
  xp_needed_to_next_level: number | null;
  unlocked_cosmetic_keys: string[];
  equipped_avatar_frame_key: string | null;
  equipped_title_prefix_key: string | null;
  total_check_ins: number;
  unique_gyms_visited: number;
  follower_count: number;
  following_count: number;
  viewer_is_following: boolean | null;
}

export interface UserActivityDayOut {
  date: string;
  count: number;
}

export interface UserCompletionActivityOut {
  from_date: string;
  to_date: string;
  days: UserActivityDayOut[];
  total_completions: number;
  total_tries: number;
}

export interface GymCheckInStatsOut {
  total_check_ins: number;
  unique_visitors: number;
  check_ins_last_7d: number;
}

export interface CheckInOut {
  id: string;
  gym_id: string;
  checked_in_at: string;
  utc_date: string;
  created: boolean;
  distance_m: number | null;
  xp_award?: XpAwardOut | null;
}

export interface CheckInStatusOut {
  gym_id: string;
  checked_in_today: boolean;
  distance_m: number | null;
  within_check_in_range: boolean;
  within_im_here_range: boolean;
}

export interface ImHereOut {
  check_in: CheckInOut;
  plan: ClimbingPlanOut | null;
  plan_created: boolean;
}

export interface NearbyGymItem {
  gym: GymBrief;
  distance_m: number;
  checked_in_today: boolean;
  driving_duration_s?: number | null;
  driving_duration_text?: string | null;
  driving_distance_m?: number | null;
  within_im_here_range?: boolean;
}

export interface NearbyGymsResponse {
  items: NearbyGymItem[];
  sort: "driving" | "distance";
  /** 仅前端：429 降级展示 session 缓存时的 Retry-After 秒数 */
  rateLimitRetrySec?: number;
}

export interface UserGymVisitItem {
  gym: GymBrief;
  visit_count: number;
  last_checked_in_at: string;
}

export interface UserGymVisitsOut {
  total_check_ins: number;
  unique_gyms_visited: number;
  items: UserGymVisitItem[];
}

export interface ActivityEventOut {
  id: string;
  kind: string;
  occurred_at: string;
  payload?: Record<string, unknown> | null;
}

export interface ActivityListResponse {
  items: ActivityEventOut[];
  total: number;
  page: number;
  page_size: number;
}

export interface FollowingFeedItem {
  id: string;
  source: "user" | "gym";
  kind: string;
  occurred_at: string;
  actor?: UserBrief | null;
  payload?: Record<string, unknown> | null;
}

export interface FollowingFeedSuggestions {
  recent_gyms: GymBrief[];
  recent_routes: RouteMini[];
}

export interface FollowingFeedResponse {
  items: FollowingFeedItem[];
  total: number;
  page: number;
  page_size: number;
  following_user_count: number;
  following_gym_count: number;
  following_gyms: GymBrief[];
  following_users: UserBrief[];
  suggestions?: FollowingFeedSuggestions | null;
}

export interface FollowUserItem {
  user: UserBrief;
  followed_at: string;
}

export interface FollowListResponse {
  items: FollowUserItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface FollowActionOut {
  following: boolean;
  follower_count: number;
  following_count: number;
}

export interface GuestbookMessageOut {
  id: string;
  body: string;
  created_at: string;
  author: UserBrief;
  viewer_is_following: boolean | null;
  viewer_can_delete: boolean;
  like_count: number;
  viewer_has_liked: boolean | null;
}

export interface GuestbookLikeOut {
  like_count: number;
  viewer_has_liked: boolean;
}

export interface GuestbookListResponse {
  items: GuestbookMessageOut[];
  total: number;
  page: number;
  page_size: number;
}

export interface GymBrief {
  id: string;
  name: string;
  city: string;
}

/** 地图标注用轻量坐标（GET /api/gyms/map） */
export interface GymMapPin {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
}

export interface GymOut extends GymBrief {
  description: string | null;
  latitude: string | null;
  longitude: string | null;
  address: string | null;
  route_reset_cycle_days: 15 | 30 | 45 | 60 | 90;
  created_by: UserBrief;
  created_at: string;
  updated_at: string;
  gym_admins: UserBrief[];
  viewer_is_gym_admin: boolean;
  follower_count: number;
  viewer_is_following: boolean | null;
  xp_award?: XpAwardOut | null;
}

export interface InteractionOut {
  completed: boolean;
  try_count: number;
  comment: string | null;
  updated_at: string;
  xp_award?: XpAwardOut | null;
  media?: BetaMediaOut[];
}

export interface TryOut {
  completed: boolean;
  try_count: number;
  comment: string | null;
  updated_at: string;
  route_try_count: number;
  my_try_count: number;
  xp_award?: XpAwardOut | null;
  media?: BetaMediaOut[];
}

export interface BetaMediaOut {
  id: string;
  kind: "image" | "video";
  public_url: string;
  thumb_url?: string | null;
  mime_type: string;
  byte_size?: number | null;
  duration_ms?: number | null;
  sort_order: number;
}

export interface RouteListItem {
  id: string;
  gym: GymBrief;
  title: string | null;
  difficulty: Difficulty;
  setter_name: string | null;
  holds_color: HoldsColor | null;
  status: RouteStatus;
  is_beginner_friendly: boolean;
  /** 上传时由 vision_service 给出的「是否岩壁」CLIP 评分（0–1）；纯审计字段。 */
  image_review_score?: number | null;
  /** 评分模型标识；切模型时该值变化，便于审计 */
  image_review_model_version?: string | null;
  image_url: string;
  image_thumb_url: string | null;
  created_at: string;
  created_by: UserBrief;
  try_count: number;
  comment_count: number;
  completed_count: number;
  /** 当前登录用户是否已标记完成；未登录时为 null */
  my_completed?: boolean | null;
  /** 当前登录用户对该线路的尝试次数；未登录时为 null */
  my_try_count?: number | null;
  /** 已落库的岩点数量（脑攀几何） */
  hold_count?: number;
  /** 岩点数 ≥ 3，可进入脑攀 */
  has_brain_puzzle?: boolean;
}

export interface RouteDetail extends RouteListItem {
  description: string | null;
  completed_count: number;
  updated_at: string;
  my_interaction: InteractionOut | null;
  /** 当前登录用户是否为该线路所属岩馆的岩馆管理员（不含站点管理员） */
  viewer_is_gym_admin: boolean;
  is_beginner_friendly: boolean;
  extra_image_urls: string[];
  /** 裁切后的岩壁参考图（标注前、无高亮）；供训练/审计，老数据可为空 */
  source_image_url?: string | null;
  source_image_thumb_url?: string | null;
  xp_award?: XpAwardOut | null;
}

export interface ChallengeParticipationOut {
  challenge_id: string;
  current_value: number;
  target_value: number;
  progress_json: Record<string, unknown>;
  completed_at: string | null;
  joined_at: string;
  percent: number;
}

export interface GymChallengeOut {
  id: string;
  gym_id: string;
  title: string;
  description: string | null;
  challenge_type: string;
  rules_json: Record<string, unknown>;
  status: string;
  starts_at: string;
  ends_at: string;
  xp_reward: number;
  created_by_user_id: string;
  created_at: string;
  participation: ChallengeParticipationOut | null;
  participant_count: number;
}

export interface GymChallengeListResponse {
  items: GymChallengeOut[];
}

export interface GymOpsStatsOut {
  check_ins_last_7d: number;
  unique_check_ins_last_7d: number;
  active_routes: number;
  completions_last_7d: number;
  betas_last_7d: number;
  challenge_participants_active: number;
}

export interface OnboardingTask {
  key: "profile" | "gym" | "route" | "plan";
  title: string;
  description: string;
  done: boolean;
}

export interface OnboardingStatus {
  completed: boolean;
  ready_to_claim: boolean;
  step: number;
  total_steps: number;
  next_step: number | null;
  tasks: OnboardingTask[];
  suggested_route_id: string | null;
  favorite_gym_id: string | null;
  xp_award?: XpAwardOut | null;
}

export interface OnboardingAdvanceResult {
  status: OnboardingStatus;
  xp_award: XpAwardOut | null;
}

export interface UserAchievementOut {
  achievement_key: string;
  title: string;
  description: string | null;
  earned_at: string;
}

export interface RouteListResponse {
  items: RouteListItem[];
  total: number;
  page: number;
  page_size: number;
  /** 筛选 total 为 0 时，后端附带的各色岩点随机推荐 */
  fallback_items?: RouteListItem[];
}

export type BetaVoteChoice = "like" | "dislike";
/** 线路详情 Beta 列表排序：最赞优先 / 最新优先 */
export type BetaCommentSort = "top" | "latest";

export interface CommentOut {
  user: UserBrief;
  completed: boolean;
  comment: string;
  updated_at: string;
  media?: BetaMediaOut[];
  like_count?: number;
  dislike_count?: number;
  viewer_vote?: BetaVoteChoice | null;
}

export type BetaPostSource = "text" | "video" | "challenge";

export interface BetaPostOut {
  id: string;
  source: BetaPostSource | string;
  body_text: string;
  created_at: string;
  updated_at: string;
  user: UserBrief;
  media?: BetaMediaOut[];
  like_count?: number;
  dislike_count?: number;
  viewer_vote?: BetaVoteChoice | null;
}

export interface BetaPostListResponse {
  items: BetaPostOut[];
  total: number;
  page: number;
  page_size: number;
}

export interface BetaVoteOut {
  like_count: number;
  dislike_count: number;
  viewer_vote?: BetaVoteChoice | null;
}

export interface BetaSquareItem {
  route_id: string;
  beta_author: UserBrief;
  comment: string;
  updated_at: string;
  video: BetaMediaOut;
  route_title: string;
  route_difficulty: string;
  gym_name: string;
  gym_city: string;
  like_count: number;
  dislike_count: number;
  viewer_vote?: BetaVoteChoice | null;
  viewer_is_following?: boolean | null;
}

export interface BetaSquareFeedResponse {
  items: BetaSquareItem[];
}

export interface CommentListResponse {
  items: CommentOut[];
  total: number;
  page: number;
  page_size: number;
}

export interface RouteListQuery {
  q?: string;
  city?: string;
  gym_id?: string;
  created_by_me?: boolean;
  my_manage_scope?: boolean;
  is_beginner_friendly?: boolean;
  difficulty?: Difficulty[];
  holds_color?: HoldsColor[];
  status?: "all" | "active" | "retired";
  completion?: "completed" | "not_completed";
  tried?: boolean;
  sort?: "latest" | "heat" | "nearest";
  user_latitude?: number;
  user_longitude?: number;
  user_coord_type?: "wgs84" | "bd09ll";
  page?: number;
  page_size?: number;
  /** 筛选无结果时的兜底推荐：各色岩点各随机 1 条 */
  guest_color_showcase?: boolean;
}

export interface RouteMini {
  id: string;
  gym: GymBrief;
  title: string | null;
  difficulty: Difficulty;
  setter_name: string | null;
  holds_color: HoldsColor | null;
  status: RouteStatus;
  image_url: string;
  image_thumb_url: string | null;
  created_at: string;
}

export interface MyInteractionItem {
  route: RouteMini;
  interaction: InteractionOut;
}

export interface MyInteractionListResponse {
  items: MyInteractionItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface GymCheckInFeedItem {
  gym: GymBrief;
  checked_in_at: string;
}

export type MyFeedItem =
  | {
      kind: "route_interaction";
      occurred_at: string;
      route_interaction: MyInteractionItem;
    }
  | {
      kind: "gym_check_in";
      occurred_at: string;
      gym_check_in: GymCheckInFeedItem;
    }
  | {
      kind: "route_created";
      occurred_at: string;
      route_created: RouteMini;
    };

export interface MyFeedListResponse {
  items: MyFeedItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface AdminCommentItem {
  route: RouteMini;
  user: UserBrief;
  completed: boolean;
  comment: string;
  updated_at: string;
}

export interface AdminCommentListResponse {
  items: AdminCommentItem[];
  total: number;
  page: number;
  page_size: number;
}

export type PlanTimeSlot =
  | "slot_1300_1530"
  | "slot_1531_1800"
  | "slot_1801_plus"
  | "custom"
  | "morning"
  | "afternoon"
  | "evening";
export type PlanVisibility = "public" | "followers" | "link_only";
export type PlanStatus = "active" | "cancelled" | "expired";
export type PlanSource = "single" | "rule";

export interface ClimbingPlanOut {
  id: string;
  user_id: string;
  gym_id: string;
  plan_date: string;
  time_slot: PlanTimeSlot;
  starts_at: string | null;
  ends_at: string | null;
  note: string | null;
  visibility: PlanVisibility;
  share_token?: string | null;
  status: PlanStatus;
  plan_group_id: string | null;
  rule_id: string | null;
  time_slot_label?: string | null;
  source?: PlanSource | null;
  created_at: string;
  updated_at: string;
  user?: UserBrief | null;
  gym?: GymBrief | null;
  is_mine?: boolean;
  share_path?: string | null;
  xp_award?: XpAwardOut | null;
}

export interface ClimbingPlanGroup {
  plan_date: string;
  time_slot: PlanTimeSlot;
  starts_at: string | null;
  ends_at: string | null;
  count: number;
  plans: ClimbingPlanOut[];
}

export interface ClimbingPlanGroupedResponse {
  groups: ClimbingPlanGroup[];
  total_plans: number;
}

export interface FollowingGymPlansItem {
  gym: GymBrief;
  groups: ClimbingPlanGroup[];
  total_plans: number;
}

export interface FollowingGymsClimbingPlansResponse {
  from_date: string;
  to_date: string;
  days: number;
  gyms: FollowingGymPlansItem[];
  total_plans: number;
}

export interface ClimbingPlanCreatePayload {
  gym_id: string;
  plan_date: string;
  time_slot: PlanTimeSlot;
  starts_at?: string | null;
  ends_at?: string | null;
  note?: string | null;
  visibility?: PlanVisibility;
}

export interface ClimbingPlanUpdatePayload {
  plan_date?: string;
  time_slot?: PlanTimeSlot;
  starts_at?: string | null;
  ends_at?: string | null;
  note?: string | null;
  visibility?: PlanVisibility;
}

export interface ClimbingPlanSuggestion {
  user: UserBrief;
  plan: ClimbingPlanOut;
  reason: string;
}

export interface ClimbingPlanSuggestionsResponse {
  items: ClimbingPlanSuggestion[];
}

export interface CityClimbingPlanSummary {
  gym: GymBrief;
  group_count: number;
  plan_count: number;
}

export interface CityClimbingPlansResponse {
  city: string;
  items: CityClimbingPlanSummary[];
}

export interface ClimbingPlanRuleOut {
  id: string;
  user_id: string;
  gym_id: string;
  weekday: number;
  weekday_label: string;
  time_slot: PlanTimeSlot;
  time_slot_label: string;
  note: string | null;
  visibility: PlanVisibility;
  weeks_ahead: number;
  is_active: boolean;
  last_generated_through: string | null;
  created_at: string;
  updated_at: string;
  gym?: GymBrief | null;
}

export interface ClimbingPlanRuleCreatePayload {
  gym_id: string;
  weekday: number;
  time_slot: PlanTimeSlot;
  note?: string | null;
  visibility?: PlanVisibility;
  weeks_ahead?: number;
}

export interface ClimbingPlanRuleUpdatePayload {
  gym_id?: string;
  weekday?: number;
  time_slot?: PlanTimeSlot;
  note?: string | null;
  visibility?: PlanVisibility;
  weeks_ahead?: number;
  is_active?: boolean;
}

export interface ClimbingPlanTimelineDay {
  plan_date: string;
  weekday: number;
  weekday_label: string;
  is_today: boolean;
  plans: ClimbingPlanOut[];
}

export interface ClimbingPlanTimelineResponse {
  from_date: string;
  to_date: string;
  days: number;
  items: ClimbingPlanTimelineDay[];
  total_plans: number;
}

// ---- 脑攀题库 ----

/** 四肢：左手 / 右手 / 左脚 / 右脚 */
export type Limb = "LH" | "RH" | "LF" | "RF";

export type HoldRole = "normal" | "start" | "finish";

/** 岩点几何。坐标均归一化到 0–1，相对线路主图宽高 */
export interface PuzzleHold {
  ordinal: number;
  polygon: [number, number][];
  cx: number;
  cy: number;
  bbox_x: number;
  bbox_y: number;
  bbox_w: number;
  bbox_h: number;
  role: HoldRole;
}

export interface PuzzleBrief {
  route_id: string;
  title: string | null;
  difficulty: string;
  holds_color: HoldsColor | null;
  gym_name: string;
  gym_city: string;
  image_url: string;
  image_thumb_url: string | null;
  hold_count: number;
  solution_count: number;
  is_retired: boolean;
  solved_by_me: boolean;
}

export interface PuzzleDetail extends PuzzleBrief {
  holds: PuzzleHold[];
  setter_name: string | null;
  /** 当前登录用户最近一次交卷；进题默认载入 */
  my_solution?: BrainSolution | null;
  /** 最多 3 套可管理解法（新→旧） */
  my_solutions?: BrainSolution[];
}

export interface PuzzleListResponse {
  items: PuzzleBrief[];
  total: number;
  page: number;
  page_size: number;
}

/** 一步动作落在哪：岩点 / 墙面（无点）/ 松开悬空 */
export type ContactKind = "hold" | "wall" | "free";

export interface BrainMove {
  limb: Limb;
  /** 历史解法没有这个字段，缺省即 "hold" */
  kind?: ContactKind;
  /** kind = "hold" 时的岩点 ordinal */
  hold?: number | null;
  /** kind = "wall" 时的归一化落点 */
  x?: number | null;
  y?: number | null;
}

/** 组合步：2–4 肢同时换点，回放时一拍同动 */
export interface BrainChord {
  simultaneous: BrainMove[];
}

/** 转身动作：从当前朝向翻到另一面；开局固定为面朝墙 */
export interface BrainTurn {
  turn: "around";
}

/** 解法中的一步：单肢、组合或转身 */
export type BrainStep = BrainMove | BrainChord | BrainTurn;

export function isBrainChord(step: BrainStep): step is BrainChord {
  return (
    typeof step === "object" &&
    step != null &&
    "simultaneous" in step &&
    Array.isArray((step as BrainChord).simultaneous)
  );
}

export function isBrainTurn(step: BrainStep): step is BrainTurn {
  return (
    typeof step === "object" &&
    step != null &&
    "turn" in step &&
    (step as BrainTurn).turn === "around"
  );
}

export interface BrainSolution {
  id: string;
  moves: BrainStep[];
  move_count: number;
  duration_ms: number | null;
  from_completer: boolean;
  created_at: string;
  author_user_id?: string | null;
  author_username: string | null;
  author_avatar_url: string | null;
  /** 完整作者：时间线进主页 / 关注 */
  author?: UserBrief | null;
  viewer_is_following?: boolean | null;
  feasibility_score?: number | null;
  stability_score?: number | null;
  intensity_score?: number | null;
  like_count?: number;
  dislike_count?: number;
  viewer_vote?: BetaVoteChoice | null;
}

export interface BrainSolutionListResponse {
  items: BrainSolution[];
  total: number;
  page: number;
  page_size: number;
}

export interface BrainHoldStat {
  ordinal: number;
  use_count: number;
  hand_count: number;
  foot_count: number;
  first_move_count: number;
}

/** 墙面落点的网格聚合，用于「大家在哪片墙上蹭脚」热力图 */
export interface BrainWallStat {
  gx: number;
  gy: number;
  cx: number;
  cy: number;
  use_count: number;
  hand_count: number;
  foot_count: number;
}

export interface BrainConsensus {
  solution_count: number;
  completer_count: number;
  move_count_median: number | null;
  move_count_min: number | null;
  hold_stats: BrainHoldStat[];
  wall_stats: BrainWallStat[];
  popular: BrainSolution[];
  /** 可供前端按评分排序浏览 */
  solutions?: BrainSolution[];
  my_solution: BrainSolution | null;
  my_rarity: number | null;
  my_verdict: "mainstream" | "variant" | "original" | null;
}
