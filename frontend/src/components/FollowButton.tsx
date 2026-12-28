import { useMutation, useQueryClient } from "@tanstack/react-query";
import { followUser, unfollowUser } from "../api/follows";
import { describeApiFailure, isApiUnauthorized } from "../api/client";
import { useRequireAuth } from "../hooks/useRequireAuth";

interface Props {
  username: string;
  isFollowing: boolean;
  disabled?: boolean;
  /** 取关时是否弹出确认；默认 true */
  confirmUnfollow?: boolean;
  /** 已关注时的按钮文案；默认「已关注」 */
  followingLabel?: string;
  onFollowingChange?: (next: boolean) => void;
}

export function FollowButton({
  username,
  isFollowing,
  disabled,
  confirmUnfollow = true,
  followingLabel = "已关注",
  onFollowingChange,
}: Props) {
  const qc = useQueryClient();
  const { redirectIfUnauthorized } = useRequireAuth();

  const mut = useMutation({
    mutationFn: async () => {
      if (isFollowing) {
        if (confirmUnfollow && !window.confirm(`确定不再关注 @${username}？`)) {
          throw new Error("cancelled");
        }
        return unfollowUser(username);
      }
      return followUser(username);
    },
    onSuccess: (_data, _vars, _ctx) => {
      void qc.invalidateQueries({ queryKey: ["user-profile"] });
      void qc.invalidateQueries({ queryKey: ["following-feed"] });
      void qc.invalidateQueries({ queryKey: ["guestbook-messages"] });
      void qc.invalidateQueries({ queryKey: ["follow-list"] });
      onFollowingChange?.(!isFollowing);
    },
    onError: (err) => {
      redirectIfUnauthorized(err);
    },
  });

  if (disabled) return null;

  return (
    <div>
      <button
        type="button"
        className={isFollowing ? "btn text-xs" : "btn btn-primary text-xs"}
        disabled={mut.isPending}
        onClick={() => mut.mutate()}
      >
        {mut.isPending ? "处理中…" : isFollowing ? followingLabel : "关注"}
      </button>
      {mut.isError && mut.error instanceof Error && mut.error.message !== "cancelled" && !isApiUnauthorized(mut.error) && (
        <p className="mt-1 text-xs text-red-600">
          {describeApiFailure(mut.error, "操作失败")}
        </p>
      )}
    </div>
  );
}
