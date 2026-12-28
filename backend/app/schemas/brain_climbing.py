"""脑攀题库 DTO。"""
from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal, Optional, Union
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.route_hold import HoldRole
from app.models.route_solution import Limb
from app.schemas.common import UserBrief

# 一条线路最多允许的动作数：正常抱石解法 8–30 步，留足冗余同时挡住构造超大 payload
MAX_MOVES = 120

# 接触类型：踩岩点 / 蹭墙面（无点）/ 松开悬空
ContactKind = Literal["hold", "wall", "free"]

# 墙面点是自由落点，统计前先归一化归桶：两个人蹭在同一片墙上应当算同一处。
# 20×28 大致对应竖构图照片上边长 5cm 量级的格子，比岩点略粗但足够分辨脚区。
WALL_GRID_COLS = 20
WALL_GRID_ROWS = 28


def wall_cell(x: float, y: float) -> tuple[int, int]:
    """归一化墙面落点 → 网格坐标（gx, gy）。"""
    gx = min(WALL_GRID_COLS - 1, max(0, int(x * WALL_GRID_COLS)))
    gy = min(WALL_GRID_ROWS - 1, max(0, int(y * WALL_GRID_ROWS)))
    return gx, gy


def wall_cell_center(gx: int, gy: int) -> tuple[float, float]:
    """网格坐标 → 归一化中心点，供前端画热力方块。"""
    return (gx + 0.5) / WALL_GRID_COLS, (gy + 0.5) / WALL_GRID_ROWS


class HoldOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    ordinal: int
    polygon: list[list[float]]
    cx: float
    cy: float
    bbox_x: float
    bbox_y: float
    bbox_w: float
    bbox_h: float
    role: HoldRole


class PuzzleBrief(BaseModel):
    """题库列表项。"""

    route_id: UUID
    title: Optional[str] = None
    difficulty: str
    holds_color: Optional[str] = None
    gym_name: str
    gym_city: str
    image_url: str
    image_thumb_url: Optional[str] = None
    hold_count: int
    solution_count: int
    # 线路是否还在架上；退役线路只能脑攀，无法到现场复现
    is_retired: bool
    solved_by_me: bool = False


class PuzzleDetail(PuzzleBrief):
    holds: list[HoldOut]
    # 图片原始宽高比，前端据此在加载图片前就能定好画布尺寸，避免岩点位置抖动
    setter_name: Optional[str] = None
    # 登录用户最近一次交卷；进题时默认载入，方便继续改
    my_solution: Optional["SolutionOut"] = None
    # 最多 3 套可管理解法（新→旧）；与 my_solution[0] 一致
    my_solutions: list["SolutionOut"] = Field(default_factory=list)


class PuzzleListResponse(BaseModel):
    items: list[PuzzleBrief]
    total: int
    page: int
    page_size: int


class ContributorPuzzleOut(BaseModel):
    route_id: UUID
    title: Optional[str] = None
    difficulty: str
    image_thumb_url: Optional[str] = None
    solution_count: int


class ContributorStatsOut(BaseModel):
    puzzle_count: int
    solved_by_others_count: int
    top_puzzles: list[ContributorPuzzleOut] = Field(default_factory=list)


class MoveIn(BaseModel):
    """单肢动作。

    ``kind`` 缺省为 ``hold``，历史解法只有 ``{limb, hold}``，反序列化后语义不变。
    """

    model_config = ConfigDict(extra="forbid")

    limb: Limb
    kind: ContactKind = "hold"
    hold: Optional[int] = Field(default=None, ge=1, description="引用 route_holds.ordinal")
    # kind=wall 时的归一化落点（相对线路主图宽高）
    x: Optional[float] = Field(default=None, ge=0, le=1)
    y: Optional[float] = Field(default=None, ge=0, le=1)

    @model_validator(mode="after")
    def _shape(self) -> "MoveIn":
        if self.kind == "hold":
            if self.hold is None:
                raise ValueError("踩岩点的动作必须给出 hold")
            self.x = None
            self.y = None
        elif self.kind == "wall":
            if self.x is None or self.y is None:
                raise ValueError("踩墙面的动作必须给出 x/y")
            self.hold = None
        else:
            self.hold = None
            self.x = None
            self.y = None
        return self


class ChordIn(BaseModel):
    """组合步：2–4 肢同时换点，回放时一拍同动。"""

    model_config = ConfigDict(extra="forbid")

    simultaneous: list[MoveIn] = Field(min_length=2, max_length=4)

    @model_validator(mode="after")
    def _unique_limbs(self) -> "ChordIn":
        limbs = [m.limb for m in self.simultaneous]
        if len(limbs) != len(set(limbs)):
            raise ValueError("组合步内肢体不能重复")
        return self


class TurnIn(BaseModel):
    """转身动作：开局面朝墙，每出现一次就在面墙/背墙之间切换。"""

    model_config = ConfigDict(extra="forbid")

    turn: Literal["around"]


# 有 simultaneous 的是组合步、有 turn 的是转身，否则按单肢解析（旧客户端兼容）
StepIn = Annotated[Union[ChordIn, TurnIn, MoveIn], Field(union_mode="smart")]


class SolutionSubmit(BaseModel):
    # 允许一拍解法：起步姿势本身就是一个合法组合拍，限时模式下也不能把用户锁死。
    moves: list[StepIn] = Field(min_length=1, max_length=MAX_MOVES)
    duration_ms: Optional[int] = Field(default=None, ge=0, le=24 * 3600 * 1000)
    # 活跃槽已满（3 套）且新序列签名不同时，指定要覆盖的解法 id
    replace_solution_id: Optional[UUID] = None

    @field_validator("moves")
    @classmethod
    def _no_immediate_repeat(cls, v: list) -> list:
        # 逐拍维护身体状态：即使中间动了别的肢体，也不能让某只手脚原地再记一步。
        def contact_key(m: MoveIn) -> tuple:
            if m.kind == "wall":
                return ("wall", *wall_cell(m.x or 0.0, m.y or 0.0))
            return (m.kind, m.hold)

        def limb_map(step) -> dict:
            if isinstance(step, TurnIn):
                return {}
            moves = step.simultaneous if isinstance(step, ChordIn) else [step]
            return {m.limb: contact_key(m) for m in moves}

        current: dict = {}
        for step in v:
            upcoming = limb_map(step)
            for limb, key in upcoming.items():
                if current.get(limb) == key:
                    raise ValueError("同一肢体已经停在该处，不能重复记录")
            current.update(upcoming)
        return v


class MoveOut(BaseModel):
    limb: Limb
    kind: ContactKind = "hold"
    hold: Optional[int] = None
    x: Optional[float] = None
    y: Optional[float] = None


class ChordOut(BaseModel):
    simultaneous: list[MoveOut]


class TurnOut(BaseModel):
    turn: Literal["around"]


StepOut = Annotated[Union[ChordOut, TurnOut, MoveOut], Field(union_mode="smart")]


class SolutionOut(BaseModel):
    id: UUID
    moves: list[StepOut]
    move_count: int
    duration_ms: Optional[int] = None
    from_completer: bool
    created_at: datetime
    author_user_id: Optional[UUID] = None
    author_username: Optional[str] = None
    # 回放时把假人的头换成作者头像，代入感更强
    author_avatar_url: Optional[str] = None
    # 完整作者信息：时间线点头像进主页 / 关注
    author: Optional[UserBrief] = None
    viewer_is_following: Optional[bool] = None
    # 标准体型估算；旧解法懒回填前可能暂时为空
    feasibility_score: Optional[int] = None
    stability_score: Optional[int] = None
    intensity_score: Optional[int] = None
    like_count: int = 0
    dislike_count: int = 0
    viewer_vote: Optional[Literal["like", "dislike"]] = None


class SolutionListResponse(BaseModel):
    """线路详情时间线 / 揭晓页排序用。"""

    items: list[SolutionOut]
    total: int
    page: int
    page_size: int


class HoldStat(BaseModel):
    """单个岩点在众人解法中的使用情况。"""

    ordinal: int
    use_count: int
    # 用手 / 用脚各占多少，揭晓页据此区分「手点」与「脚点」
    hand_count: int
    foot_count: int
    # 作为起手第一下的次数，用于起手热力图
    first_move_count: int


class WallStat(BaseModel):
    """墙面（无岩点）落点的网格聚合。"""

    gx: int
    gy: int
    # 网格中心的归一化坐标，前端直接拿来定位热力方块
    cx: float
    cy: float
    use_count: int
    hand_count: int
    foot_count: int


class ConsensusOut(BaseModel):
    """共识揭晓：不给标准答案，只呈现大家怎么爬。"""

    solution_count: int
    completer_count: int
    move_count_median: Optional[int] = None
    move_count_min: Optional[int] = None
    hold_stats: list[HoldStat]
    # 大家在哪片墙上蹭脚/摸墙
    wall_stats: list[WallStat] = Field(default_factory=list)
    # 出现频次最高的几条完整解法及其票数
    popular: list[SolutionOut]
    # 可供排序浏览的解法列表（含评分，上限见服务层）
    solutions: list[SolutionOut] = Field(default_factory=list)
    my_solution: Optional[SolutionOut] = None
    # 我的解法相对大众的稀有度：0–1，越高越少见
    my_rarity: Optional[float] = None
    my_verdict: Optional[Literal["mainstream", "variant", "original"]] = None
