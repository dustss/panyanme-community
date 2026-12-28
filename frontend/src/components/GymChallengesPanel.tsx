import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createGymChallenge,
  getGymOpsStats,
  joinGymChallenge,
  listGymChallenges,
  updateGymChallenge,
} from "../api/challenges";
import { useAuth } from "../auth/AuthContext";
import { ShareLinkButton } from "./ShareLinkButton";
import type { GymChallengeOut } from "../types";

const CHALLENGE_TYPES: { value: string; label: string }[] = [
  { value: "check_in_count", label: "打卡次数" },
  { value: "route_completed_count", label: "完攀条数" },
  { value: "distinct_holds_colors", label: "岩点颜色种类" },
  { value: "beta_count", label: "写 Beta 条数" },
  { value: "routes_uploaded_liked", label: "上传获 Try 线路" },
];

function challengeTypeLabel(t: string): string {
  return CHALLENGE_TYPES.find((x) => x.value === t)?.label ?? t;
}

function ChallengeCard({
  ch,
  gymId,
  onJoin,
}: {
  ch: GymChallengeOut;
  gymId: string;
  onJoin: () => void;
}) {
  const p = ch.participation;
  const done = !!p?.completed_at;
  const pct = p?.percent ?? 0;

  return (
    <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-4">
      <h3 className="font-semibold text-ink-900">{ch.title}</h3>
      {ch.description && <p className="mt-1 text-xs text-ink-600">{ch.description}</p>}
      <p className="mt-2 text-xs text-ink-500">
        {challengeTypeLabel(ch.challenge_type)} · 目标 {String(ch.rules_json?.target_count ?? 1)}{" "}
        · 奖励 {ch.xp_reward} XP · {ch.participant_count} 人参与
      </p>
      {p && (
        <div className="mt-3">
          <div className="h-2 overflow-hidden rounded-full bg-ink-100">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${pct}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-ink-600">
            {done ? "已完成" : `${p.current_value} / ${p.target_value}`}（{pct}%）
          </p>
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {!p && (
          <button type="button" className="btn btn-primary text-xs" onClick={onJoin}>
            参与挑战
          </button>
        )}
        {done && (
          <ShareLinkButton
            path={`/gyms/${gymId}`}
            label="分享成绩"
            shareText={`我在攀岩社区完成了挑战「${ch.title}」！`}
          />
        )}
        <Link to={`/?gym_id=${gymId}`} className="btn text-xs">
          去找线路
        </Link>
      </div>
    </div>
  );
}

export function GymChallengesPanel({
  gymId,
  canManage,
  qrLanding,
}: {
  gymId: string;
  canManage: boolean;
  qrLanding?: boolean;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [ctype, setCtype] = useState("route_completed_count");
  const [target, setTarget] = useState(5);
  const [days, setDays] = useState(30);

  const challenges = useQuery({
    queryKey: ["gym-challenges", gymId],
    queryFn: () => listGymChallenges(gymId, "active"),
  });

  const ops = useQuery({
    queryKey: ["gym-ops", gymId],
    queryFn: () => getGymOpsStats(gymId),
    enabled: canManage,
  });

  const joinMut = useMutation({
    mutationFn: (challengeId: string) => joinGymChallenge(gymId, challengeId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gym-challenges", gymId] }),
  });

  const createMut = useMutation({
    mutationFn: () => {
      const now = new Date();
      const end = new Date(now.getTime() + days * 86400000);
      return createGymChallenge(gymId, {
        title: title.trim(),
        challenge_type: ctype,
        rules: { target_count: target },
        starts_at: now.toISOString(),
        ends_at: end.toISOString(),
        xp_reward: 50,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["gym-challenges", gymId] });
      setShowCreate(false);
      setTitle("");
    },
  });

  const endMut = useMutation({
    mutationFn: (challengeId: string) =>
      updateGymChallenge(gymId, challengeId, { status: "ended" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["gym-challenges", gymId] }),
  });

  return (
    <section className="mt-6 rounded-2xl border border-ink-200 bg-white p-4">
      {qrLanding && (
        <p className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          扫码到店：参加馆内挑战、打卡并获得经验值。
        </p>
      )}
      <h2 className="text-sm font-semibold text-ink-900">进行中挑战</h2>
      <p className="mt-1 text-xs text-ink-500">
        参与挑战，完攀/打卡/Beta 等行为会自动累计进度。
      </p>
      <div className="mt-2">
        <ShareLinkButton path={`/gyms/${gymId}?src=qr`} label="复制馆内扫码链接" />
      </div>

      {canManage && ops.data && (
        <div className="mt-4 grid grid-cols-2 gap-2 text-xs md:grid-cols-3">
          <Stat label="7日打卡" value={ops.data.check_ins_last_7d} />
          <Stat label="7日独立访客" value={ops.data.unique_check_ins_last_7d} />
          <Stat label="在架线路" value={ops.data.active_routes} />
          <Stat label="7日完攀" value={ops.data.completions_last_7d} />
          <Stat label="7日 Beta" value={ops.data.betas_last_7d} />
          <Stat label="挑战参与" value={ops.data.challenge_participants_active} />
        </div>
      )}

      {canManage && (
        <>
          <button
            type="button"
            className="btn mt-4 text-xs"
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? "收起" : "创建挑战"}
          </button>
          {showCreate && (
            <div className="mt-3 space-y-2 rounded-lg border border-ink-200 bg-ink-50 p-3 text-xs">
              <input
                className="input w-full"
                placeholder="挑战标题"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <select
                className="input w-full"
                value={ctype}
                onChange={(e) => setCtype(e.target.value)}
              >
                {CHALLENGE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <label className="flex items-center gap-2">
                目标数量
                <input
                  type="number"
                  min={1}
                  className="input w-20"
                  value={target}
                  onChange={(e) => setTarget(Number(e.target.value))}
                />
              </label>
              <label className="flex items-center gap-2">
                持续天数
                <input
                  type="number"
                  min={1}
                  className="input w-20"
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!title.trim() || createMut.isPending}
                onClick={() => createMut.mutate()}
              >
                发布
              </button>
            </div>
          )}
        </>
      )}

      {challenges.isLoading && <p className="mt-4 text-sm text-ink-500">加载中…</p>}
      {challenges.data?.items.length === 0 && (
        <p className="mt-4 text-sm text-ink-500">暂无进行中的挑战。</p>
      )}
      <div className="mt-4 space-y-3">
        {challenges.data?.items.map((ch) => (
          <div key={ch.id}>
            <ChallengeCard
              ch={ch}
              gymId={gymId}
              onJoin={() => {
                if (!user) {
                  window.location.href = `/login?redirect=${encodeURIComponent(`/gyms/${gymId}`)}`;
                  return;
                }
                joinMut.mutate(ch.id);
              }}
            />
            {canManage && ch.status === "active" && (
              <button
                type="button"
                className="mt-1 text-xs text-red-600 hover:underline"
                onClick={() => {
                  if (window.confirm("结束该挑战？")) endMut.mutate(ch.id);
                }}
              >
                结束挑战
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-ink-100 bg-ink-50 px-2 py-2">
      <div className="text-ink-500">{label}</div>
      <div className="font-semibold text-ink-900">{value}</div>
    </div>
  );
}
