import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createGuestbookMessage,
  deleteGuestbookMessage,
  listGuestbook,
  setGuestbookLike,
} from "../api/guestbook";
import { describeApiFailure, isApiUnauthorized } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { buildLoginHref, useRequireAuth } from "../hooks/useRequireAuth";
import type { GuestbookListResponse } from "../types";
import { AvatarWithFrame } from "./AvatarWithFrame";
import { FollowButton } from "./FollowButton";
import { Loading, ErrorBlock } from "./Loading";
import { UserDisplayName } from "./UserDisplayName";
import clsx from "clsx";

function formatWhen(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function GuestbookPanel({ shell = false }: { shell?: boolean }) {
  const { user } = useAuth();
  const { redirectIfUnauthorized } = useRequireAuth();
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState("");
  const pageSize = 20;

  const list = useQuery({
    queryKey: ["guestbook-messages", page],
    queryFn: () => listGuestbook(page, pageSize),
  });

  const totalPages = useMemo(() => {
    if (!list.data) return 1;
    return Math.max(1, Math.ceil(list.data.total / list.data.page_size));
  }, [list.data]);

  const createMut = useMutation({
    mutationFn: () => createGuestbookMessage(draft),
    onSuccess: () => {
      setDraft("");
      setPage(1);
      void qc.invalidateQueries({ queryKey: ["guestbook-messages"] });
    },
    onError: (err) => {
      redirectIfUnauthorized(err);
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteGuestbookMessage(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["guestbook-messages"] });
    },
    onError: (err) => {
      redirectIfUnauthorized(err);
    },
  });

  const likeMut = useMutation({
    mutationFn: ({ id, liked }: { id: string; liked: boolean }) =>
      setGuestbookLike(id, liked),
    onMutate: async ({ id, liked }) => {
      await qc.cancelQueries({ queryKey: ["guestbook-messages", page] });
      const previous = qc.getQueryData<GuestbookListResponse>(["guestbook-messages", page]);
      qc.setQueryData<GuestbookListResponse>(["guestbook-messages", page], (cur) => {
        if (!cur) return cur;
        return {
          ...cur,
          items: cur.items.map((item) => {
            if (item.id !== id) return item;
            const wasLiked = item.viewer_has_liked === true;
            let likeCount = item.like_count;
            if (liked && !wasLiked) likeCount += 1;
            if (!liked && wasLiked) likeCount = Math.max(0, likeCount - 1);
            return { ...item, like_count: likeCount, viewer_has_liked: liked };
          }),
        };
      });
      return { previous };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.previous) {
        qc.setQueryData(["guestbook-messages", page], ctx.previous);
      }
      redirectIfUnauthorized(err);
    },
    onSuccess: (data, vars) => {
      qc.setQueryData<GuestbookListResponse>(["guestbook-messages", page], (cur) => {
        if (!cur) return cur;
        return {
          ...cur,
          items: cur.items.map((item) =>
            item.id === vars.id
              ? {
                  ...item,
                  like_count: data.like_count,
                  viewer_has_liked: data.viewer_has_liked,
                }
              : item,
          ),
        };
      });
    },
  });

  const remaining = 500 - draft.length;
  const canSubmit = draft.trim().length > 0 && !createMut.isPending;

  return (
    <section className={shell ? "space-y-3" : "space-y-4"}>
      {user ? (
        <form
          className="rounded-2xl border border-ink-200 bg-white p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSubmit) return;
            createMut.mutate();
          }}
        >
          <label className="text-sm font-semibold text-ink-900" htmlFor="guestbook-draft">
            写一条留言
          </label>
          <p className="mt-0.5 text-xs text-ink-500">所有人都能看见；点头像可进主页并关注。</p>
          <textarea
            id="guestbook-draft"
            className="input mt-3 min-h-[5.5rem] resize-y text-sm"
            value={draft}
            maxLength={500}
            placeholder="今天爬了哪条线、约谁、想认识同城岩友…"
            onChange={(e) => setDraft(e.target.value)}
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-ink-400">还可写 {remaining} 字</span>
            <button type="submit" className="btn btn-primary text-xs" disabled={!canSubmit}>
              {createMut.isPending ? "发送中…" : "发布"}
            </button>
          </div>
          {createMut.isError &&
            createMut.error instanceof Error &&
            !isApiUnauthorized(createMut.error) && (
              <p className="mt-2 text-xs text-red-600">
                {describeApiFailure(createMut.error, "发布失败")}
              </p>
            )}
        </form>
      ) : (
        <div className="rounded-2xl border border-ink-200 bg-white px-4 py-5">
          <p className="text-sm font-semibold text-ink-900">登录后可以留言</p>
          <p className="mt-1 text-xs leading-relaxed text-ink-500">
            留言对所有人可见。点头像进入用户主页；登录后还能点赞和关注岩友。
          </p>
          <Link to={buildLoginHref("/messages")} className="btn btn-primary mt-4 inline-flex text-xs">
            登录后留言
          </Link>
        </div>
      )}

      {list.isLoading && <Loading />}
      {list.isError && <ErrorBlock message="加载留言失败" />}

      {list.data && list.data.items.length === 0 && (
        <div className="rounded-2xl border border-dashed border-ink-300 bg-white p-4">
          <p className="text-sm text-ink-700">还没有留言，来当第一条吧。</p>
        </div>
      )}

      {list.data && list.data.items.length > 0 && (
        <ul className="space-y-3">
          {list.data.items.map((item) => {
            const isSelf = user?.username === item.author.username;
            return (
              <li key={item.id} className="rounded-2xl border border-ink-200 bg-white p-4">
                <div className="flex items-start gap-3">
                  <Link
                    to={`/u/${encodeURIComponent(item.author.username)}`}
                    className="shrink-0 rounded-full hover:opacity-90"
                    aria-label={`${item.author.nickname} 的主页`}
                  >
                    <AvatarWithFrame
                      src={item.author.avatar_url}
                      alt=""
                      fallbackLetter={item.author.nickname}
                      frameKey={item.author.equipped_avatar_frame_key}
                      sizeClass="h-10 w-10"
                    />
                  </Link>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link
                        to={`/u/${encodeURIComponent(item.author.username)}`}
                        className="min-w-0 truncate text-sm font-medium text-ink-900 hover:underline"
                      >
                        <UserDisplayName user={item.author} />
                      </Link>
                      <span className="text-xs text-ink-400">@{item.author.username}</span>
                      {!isSelf && user && item.viewer_is_following != null && (
                        <FollowButton
                          username={item.author.username}
                          isFollowing={item.viewer_is_following}
                          confirmUnfollow={item.viewer_is_following}
                          followingLabel="取消关注"
                          onFollowingChange={() => {
                            void qc.invalidateQueries({ queryKey: ["guestbook-messages"] });
                          }}
                        />
                      )}
                    </div>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm text-ink-800">
                      {item.body}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <p className="text-xs text-ink-400">{formatWhen(item.created_at)}</p>
                        {user ? (
                          <button
                            type="button"
                            className={clsx(
                              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium tabular-nums",
                              item.viewer_has_liked
                                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                                : "border-ink-200 bg-white text-ink-600",
                            )}
                            disabled={likeMut.isPending && likeMut.variables?.id === item.id}
                            aria-pressed={item.viewer_has_liked === true}
                            aria-label={
                              item.viewer_has_liked
                                ? `取消点赞，当前 ${item.like_count} 赞`
                                : `点赞，当前 ${item.like_count} 赞`
                            }
                            onClick={() =>
                              likeMut.mutate({
                                id: item.id,
                                liked: item.viewer_has_liked !== true,
                              })
                            }
                          >
                            <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
                              <path d="M10.993 2.308a1.25 1.25 0 0 0-2.086.128L6.32 7.002H3.75A2.25 2.25 0 0 0 1.5 9.252v6.5A2.25 2.25 0 0 0 3.75 18h9.573a2.25 2.25 0 0 0 2.205-1.79l1.204-6.02A2.25 2.25 0 0 0 15.58 7.5H12.5l-.507-3.192Z" />
                            </svg>
                            {item.like_count}
                          </button>
                        ) : (
                          <Link
                            to={buildLoginHref("/messages")}
                            className="inline-flex items-center gap-1 rounded-full border border-ink-200 bg-white px-2 py-0.5 text-xs text-ink-600"
                            aria-label={`点赞需登录，当前 ${item.like_count} 赞`}
                          >
                            <svg viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5" aria-hidden>
                              <path d="M10.993 2.308a1.25 1.25 0 0 0-2.086.128L6.32 7.002H3.75A2.25 2.25 0 0 0 1.5 9.252v6.5A2.25 2.25 0 0 0 3.75 18h9.573a2.25 2.25 0 0 0 2.205-1.79l1.204-6.02A2.25 2.25 0 0 0 15.58 7.5H12.5l-.507-3.192Z" />
                            </svg>
                            {item.like_count}
                          </Link>
                        )}
                      </div>
                      {item.viewer_can_delete && (
                        <button
                          type="button"
                          className="text-xs text-ink-500 underline hover:text-red-700"
                          disabled={deleteMut.isPending}
                          onClick={() => {
                            if (!window.confirm("确定删除这条留言？")) return;
                            deleteMut.mutate(item.id);
                          }}
                        >
                          删除
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {list.data && totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 text-sm">
          <button
            type="button"
            className="btn"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            上一页
          </button>
          <span className="text-ink-500">
            第 {page}/{totalPages} 页
          </span>
          <button
            type="button"
            className="btn"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
          >
            下一页
          </button>
        </div>
      )}

      {deleteMut.isError &&
        deleteMut.error instanceof Error &&
        !isApiUnauthorized(deleteMut.error) && (
          <p className="text-xs text-red-600">{describeApiFailure(deleteMut.error, "删除失败")}</p>
        )}
      {likeMut.isError &&
        likeMut.error instanceof Error &&
        likeMut.error.message !== "cancelled" &&
        !isApiUnauthorized(likeMut.error) && (
          <p className="text-xs text-red-600">{describeApiFailure(likeMut.error, "点赞失败")}</p>
        )}
    </section>
  );
}
