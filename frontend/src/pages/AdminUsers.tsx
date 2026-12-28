import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import clsx from "clsx";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { ErrorBlock, Loading } from "../components/Loading";
import {
  addGymAdmin,
  listGyms,
} from "../api/gyms";
import {
  adminDeleteUser,
  adminListUsers,
  adminUpdateUserRole,
  type AdminUserItem,
} from "../api/admin";
import { useAuth } from "../auth/AuthContext";
import type { GymOut, UserRole } from "../types";

const ROLE_LABEL: Record<UserRole, string> = {
  admin: "管理员",
  uploader: "上传者",
  normal: "普通用户",
};

const ROLE_BADGE: Record<UserRole, string> = {
  admin: "border-red-300 bg-red-50 text-red-700",
  uploader: "border-blue-300 bg-blue-50 text-blue-700",
  normal: "border-ink-300 bg-ink-50 text-ink-700",
};

function formatLastSeen(iso: string | null): string {
  if (!iso) return "暂无记录";
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function UserAvatarLink({ user }: { user: AdminUserItem }) {
  const profileTo = `/u/${encodeURIComponent(user.username)}`;
  const inner = user.avatar_url ? (
    <img
      src={user.avatar_url}
      alt=""
      className="h-9 w-9 rounded-full border border-ink-200 object-cover transition hover:border-ink-400"
    />
  ) : (
    <div className="grid h-9 w-9 place-items-center rounded-full border border-ink-200 bg-ink-50 text-xs font-semibold text-ink-700 transition hover:border-ink-400">
      {user.nickname.slice(0, 1)}
    </div>
  );
  return (
    <Link
      to={profileTo}
      className="shrink-0 rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-900"
      title={`查看 @${user.username} 的公开主页`}
    >
      {inner}
    </Link>
  );
}

export function AdminUsers() {
  const { user: me } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [keyword, setKeyword] = useState("");
  const [roleFilter, setRoleFilter] = useState<UserRole | "">("");
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<string | null>(null);

  const users = useQuery({
    queryKey: ["admin-users", keyword, roleFilter, page],
    queryFn: () => adminListUsers(keyword, roleFilter, page, 20),
  });
  const gyms = useQuery({
    queryKey: ["admin-users-gyms"],
    queryFn: () => listGyms(),
  });

  const updateRole = useMutation({
    mutationFn: (p: { userId: string; role: UserRole }) =>
      adminUpdateUserRole(p.userId, p.role),
    onSuccess: () => {
      setActionError(null);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (err: any) => {
      setActionError(err?.detail || "修改角色失败");
    },
  });

  const removeUser = useMutation({
    mutationFn: (userId: string) => adminDeleteUser(userId),
    onSuccess: () => {
      setActionError(null);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
    },
    onError: (err: any) => {
      setActionError(err?.detail || "删除用户失败");
    },
  });

  const assignGymAdmin = useMutation({
    mutationFn: (p: { userId: string; gymId: string }) => addGymAdmin(p.gymId, p.userId),
    onSuccess: () => {
      setActionError(null);
      qc.invalidateQueries({ queryKey: ["admin-users"] });
      qc.invalidateQueries({ queryKey: ["gyms"] });
      qc.invalidateQueries({ queryKey: ["admin-users-gyms"] });
    },
    onError: (err: any) => {
      setActionError(err?.detail || "设置岩馆管理员失败");
    },
  });

  const totalPages = useMemo(() => {
    if (!users.data) return 1;
    return Math.max(1, Math.ceil(users.data.total / users.data.page_size));
  }, [users.data]);

  const handlePromoteDemote = (u: AdminUserItem) => {
    if (u.role === "admin") return;
    const next: UserRole = u.role === "normal" ? "uploader" : "normal";
    const verb = next === "uploader" ? "升级为上传者" : "降级为普通用户";
    if (
      window.confirm(
        `确定将 @${u.username}（${ROLE_LABEL[u.role]}）${verb}？`
      )
    ) {
      updateRole.mutate({ userId: u.id, role: next });
    }
  };

  const handleDelete = (u: AdminUserItem) => {
    if (u.role === "admin") return;
    if (u.gym_count > 0 || u.route_count > 0) {
      window.alert(
        `@${u.username} 名下还有 ${u.gym_count} 个岩馆 / ${u.route_count} 条线路，请先转交或删除其内容后再删除账号。`
      );
      return;
    }
    if (
      window.confirm(
        `确定永久删除 @${u.username}？此操作会同时清理该用户的全部互动（完成 / Try / Beta / 评论），且不可撤销。`
      )
    ) {
      removeUser.mutate(u.id);
    }
  };

  const handleAssignGymAdmin = (u: AdminUserItem, gymId: string) => {
    if (u.role === "admin") {
      setActionError("站点管理员账号不能担任岩馆馆务");
      return;
    }
    const gym = gyms.data?.find((g) => g.id === gymId);
    if (!gym) {
      setActionError("请选择岩馆");
      return;
    }
    if (u.administered_gyms.some((g) => g.id === gymId)) {
      setActionError(`@${u.username} 已经是「${gym.name}」的岩馆管理员`);
      return;
    }
    if (
      window.confirm(`确定将 @${u.username} 设置为「${gym.name}」的岩馆管理员？`)
    ) {
      assignGymAdmin.mutate({ userId: u.id, gymId });
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-4 md:py-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold">用户管理（Admin）</h1>
            <p className="mt-1 text-xs text-ink-500">
              支持检索全站用户、在「普通用户 ↔ 上传者」之间升降级、设置岩馆管理员，以及删除账号。
            </p>
          </div>
          <Link to="/" className="btn text-xs">
            返回浏览
          </Link>
        </div>

        <form
          className="mt-4 flex flex-wrap items-center gap-2 rounded-2xl border border-ink-200 bg-white p-3"
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setKeyword(q.trim());
          }}
        >
          <input
            className="input flex-1 min-w-[160px]"
            placeholder="搜索：用户名 / 昵称"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <select
            className="input w-32"
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as UserRole | "");
              setPage(1);
            }}
          >
            <option value="">全部角色</option>
            <option value="admin">管理员</option>
            <option value="uploader">上传者</option>
            <option value="normal">普通用户</option>
          </select>
          <button className="btn btn-primary" type="submit">
            搜索
          </button>
        </form>

        {actionError && (
          <div className="mt-3">
            <ErrorBlock message={actionError} />
          </div>
        )}

        <section className="mt-4">
          {users.isLoading && <Loading />}
          {users.isError && <ErrorBlock message="加载用户列表失败" />}
          {users.data && users.data.items.length === 0 && (
            <div className="rounded-2xl border border-dashed border-ink-300 bg-white py-12 text-center text-sm text-ink-500">
              没有匹配用户。
            </div>
          )}

          {users.data && users.data.items.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-ink-200 bg-white">
              {/* 桌面端表格 */}
              <table className="hidden w-full text-sm md:table">
                <thead className="bg-ink-50 text-xs text-ink-500">
                  <tr>
                    <th className="px-3 py-2 text-left font-medium">用户</th>
                    <th className="px-3 py-2 text-left font-medium">角色 / 馆务</th>
                    <th className="px-3 py-2 text-left font-medium">创建岩馆 / 线路</th>
                    <th className="px-3 py-2 text-left font-medium">最近上线</th>
                    <th className="px-3 py-2 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {users.data.items.map((u) => (
                    <UserRow
                      key={u.id}
                      user={u}
                      isMe={me?.id === u.id}
                      busy={updateRole.isPending || removeUser.isPending || assignGymAdmin.isPending}
                      gyms={gyms.data ?? []}
                      onPromoteDemote={handlePromoteDemote}
                      onAssignGymAdmin={handleAssignGymAdmin}
                      onDelete={handleDelete}
                    />
                  ))}
                </tbody>
              </table>

              {/* 移动端卡片 */}
              <div className="divide-y divide-ink-100 md:hidden">
                {users.data.items.map((u) => (
                  <UserCard
                    key={u.id}
                    user={u}
                    isMe={me?.id === u.id}
                    busy={updateRole.isPending || removeUser.isPending || assignGymAdmin.isPending}
                    gyms={gyms.data ?? []}
                    onPromoteDemote={handlePromoteDemote}
                    onAssignGymAdmin={handleAssignGymAdmin}
                    onDelete={handleDelete}
                  />
                ))}
              </div>
            </div>
          )}
        </section>

        {users.data && totalPages > 1 && (
          <div className="mt-5 flex items-center justify-center gap-3 text-sm">
            <button
              className="btn"
              disabled={page <= 1}
              onClick={() => setPage(page - 1)}
            >
              上一页
            </button>
            <span className="text-ink-500">
              第 {page}/{totalPages} 页 · 共 {users.data.total} 人
            </span>
            <button
              className="btn"
              disabled={page >= totalPages}
              onClick={() => setPage(page + 1)}
            >
              下一页
            </button>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}

interface RowProps {
  user: AdminUserItem;
  isMe: boolean;
  busy: boolean;
  gyms: GymOut[];
  onPromoteDemote: (u: AdminUserItem) => void;
  onAssignGymAdmin: (u: AdminUserItem, gymId: string) => void;
  onDelete: (u: AdminUserItem) => void;
}

function RoleBadge({ role }: { role: UserRole }) {
  return (
    <span
      className={clsx(
        "inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium",
        ROLE_BADGE[role]
      )}
    >
      {ROLE_LABEL[role]}
    </span>
  );
}

function GymAdminTags({ user }: { user: AdminUserItem }) {
  if (user.administered_gyms.length === 0) {
    return <div className="mt-1 text-[11px] text-ink-400">暂无馆务</div>;
  }
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {user.administered_gyms.map((g) => (
        <Link
          key={g.id}
          to={`/gyms/${g.id}`}
          className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] text-emerald-700 hover:border-emerald-400"
          title={`${g.city} · ${g.name}`}
        >
          馆务 · {g.name}
        </Link>
      ))}
    </div>
  );
}

function GymAdminAssignControl({
  user,
  gyms,
  busy,
  onAssignGymAdmin,
}: {
  user: AdminUserItem;
  gyms: GymOut[];
  busy: boolean;
  onAssignGymAdmin: (u: AdminUserItem, gymId: string) => void;
}) {
  if (user.role === "admin") {
    return (
      <span className="text-[11px] text-ink-400" title="站点管理员不担任馆务">
        不适用
      </span>
    );
  }
  const [gymId, setGymId] = useState("");
  const existingIds = useMemo(
    () => new Set(user.administered_gyms.map((g) => g.id)),
    [user.administered_gyms],
  );
  const availableGyms = useMemo(
    () => gyms.filter((g) => !existingIds.has(g.id)),
    [existingIds, gyms],
  );

  return (
    <div className="flex flex-wrap justify-end gap-1.5">
      <select
        className="input w-40 py-1.5 text-xs"
        value={gymId}
        disabled={busy || availableGyms.length === 0}
        onChange={(e) => setGymId(e.target.value)}
      >
        <option value="">{availableGyms.length ? "选择岩馆" : "已覆盖全部岩馆"}</option>
        {availableGyms.map((g) => (
          <option key={g.id} value={g.id}>
            {g.name} · {g.city}
          </option>
        ))}
      </select>
      <button
        className="btn text-xs"
        disabled={busy || !gymId}
        onClick={() => {
          onAssignGymAdmin(user, gymId);
          setGymId("");
        }}
      >
        设为馆务
      </button>
    </div>
  );
}

function UserRow({
  user,
  isMe,
  busy,
  gyms,
  onPromoteDemote,
  onAssignGymAdmin,
  onDelete,
}: RowProps) {
  const isAdmin = user.role === "admin";
  const promoteLabel = user.role === "normal" ? "升级为上传者" : "降级为普通用户";

  return (
    <tr className="border-t border-ink-100 align-middle">
      <td className="px-3 py-3">
        <div className="flex items-center gap-3">
          <UserAvatarLink user={user} />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink-900">
              {user.nickname}
              {isMe && (
                <span className="ml-2 rounded bg-ink-900 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  我
                </span>
              )}
            </div>
            <div className="truncate text-xs text-ink-500">@{user.username}</div>
          </div>
        </div>
      </td>
      <td className="px-3 py-3">
        <RoleBadge role={user.role} />
        <GymAdminTags user={user} />
      </td>
      <td className="px-3 py-3 text-xs text-ink-600">
        岩馆 {user.gym_count} · 线路 {user.route_count}
      </td>
      <td className="px-3 py-3 text-xs text-ink-500" title={`注册于 ${new Date(user.created_at).toLocaleDateString("zh-CN")}`}>
        {formatLastSeen(user.last_seen_at)}
      </td>
      <td className="px-3 py-3 text-right">
        <div className="inline-flex flex-wrap justify-end gap-2">
          <GymAdminAssignControl
            user={user}
            gyms={gyms}
            busy={busy}
            onAssignGymAdmin={onAssignGymAdmin}
          />
          <button
            className="btn text-xs"
            disabled={busy || isAdmin || isMe}
            title={isAdmin ? "管理员账号不可调整" : isMe ? "不能操作自己" : ""}
            onClick={() => onPromoteDemote(user)}
          >
            {promoteLabel}
          </button>
          <button
            className="btn btn-danger text-xs"
            disabled={busy || isAdmin || isMe}
            title={isAdmin ? "管理员账号不可删除" : isMe ? "不能删除自己" : ""}
            onClick={() => onDelete(user)}
          >
            删除
          </button>
        </div>
      </td>
    </tr>
  );
}

function UserCard({
  user,
  isMe,
  busy,
  gyms,
  onPromoteDemote,
  onAssignGymAdmin,
  onDelete,
}: RowProps) {
  const isAdmin = user.role === "admin";
  const promoteLabel = user.role === "normal" ? "升级为上传者" : "降级为普通用户";

  return (
    <div className="flex flex-col gap-2 p-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <UserAvatarLink user={user} />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink-900">
              {user.nickname}
              {isMe && (
                <span className="ml-2 rounded bg-ink-900 px-1.5 py-0.5 text-[10px] font-medium text-white">
                  我
                </span>
              )}
            </div>
            <div className="truncate text-xs text-ink-500">@{user.username}</div>
          </div>
        </div>
        <RoleBadge role={user.role} />
      </div>
      <div className="text-xs text-ink-500">
        岩馆 {user.gym_count} · 线路 {user.route_count} · 最近上线{" "}
        {formatLastSeen(user.last_seen_at)}
      </div>
      <GymAdminTags user={user} />
      <div className="flex flex-wrap gap-2">
        <GymAdminAssignControl
          user={user}
          gyms={gyms}
          busy={busy}
          onAssignGymAdmin={onAssignGymAdmin}
        />
        <button
          className="btn text-xs"
          disabled={busy || isAdmin || isMe}
          onClick={() => onPromoteDemote(user)}
        >
          {promoteLabel}
        </button>
        <button
          className="btn btn-danger text-xs"
          disabled={busy || isAdmin || isMe}
          onClick={() => onDelete(user)}
        >
          删除
        </button>
      </div>
    </div>
  );
}
