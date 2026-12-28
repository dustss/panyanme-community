import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loading, ErrorBlock } from "./Loading";
import {
  getNotificationPreferences,
  patchNotificationPreferences,
} from "../api/notifications";
import { describeApiFailure } from "../api/client";

export function NotificationPreferencesPanel() {
  const qc = useQueryClient();

  const prefs = useQuery({
    queryKey: ["notification-preferences"],
    queryFn: getNotificationPreferences,
  });

  const savePrefs = useMutation({
    mutationFn: patchNotificationPreferences,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["notification-preferences"] });
    },
  });

  return (
    <div className="space-y-3">
      {prefs.isLoading && <Loading />}
      {prefs.isError && (
        <ErrorBlock message={describeApiFailure(prefs.error, "加载通知设置失败")} />
      )}
      {prefs.data && (
        <div className="space-y-3">
          <PrefRow
            label="站点功能更新"
            description="网站发布新功能或重要改进时通知我"
            checked={prefs.data.allow_site_update ?? true}
            disabled={savePrefs.isPending}
            onChange={(v) => savePrefs.mutate({ allow_site_update: v })}
          />
          <PrefRow
            label="成为岩馆管理员"
            description="被站点管理员任命为某馆岩馆管理员时通知我"
            checked={prefs.data.allow_gym_admin_promoted}
            disabled={savePrefs.isPending}
            onChange={(v) => savePrefs.mutate({ allow_gym_admin_promoted: v })}
          />
          <PrefRow
            label="我的线路被尝试"
            description="其他用户对我的线路点击 Try 时通知我"
            checked={prefs.data.allow_route_tried}
            disabled={savePrefs.isPending}
            onChange={(v) => savePrefs.mutate({ allow_route_tried: v })}
          />
          <PrefRow
            label="我的线路有新的 Beta"
            description="其他用户为我的线路发表 Beta 文字时通知我"
            checked={prefs.data.allow_route_new_beta}
            disabled={savePrefs.isPending}
            onChange={(v) => savePrefs.mutate({ allow_route_new_beta: v })}
          />
          <PrefRow
            label="岩馆线路动态"
            description="我管理的岩馆有新线路上传，或我关注的岩馆有线路更新时通知我"
            checked={prefs.data.allow_gym_new_route}
            disabled={savePrefs.isPending}
            onChange={(v) => savePrefs.mutate({ allow_gym_new_route: v })}
          />
          <PrefRow
            label="约爬时段重叠"
            description="有人与你计划同馆同时段来攀时通知我"
            checked={prefs.data.allow_plan_overlap ?? true}
            disabled={savePrefs.isPending}
            onChange={(v) => savePrefs.mutate({ allow_plan_overlap: v })}
          />
          <PrefRow
            label="攀爬计划提醒"
            description="我的攀爬计划即将开始前提醒我"
            checked={prefs.data.allow_plan_reminder ?? true}
            disabled={savePrefs.isPending}
            onChange={(v) => savePrefs.mutate({ allow_plan_reminder: v })}
          />
        </div>
      )}
    </div>
  );
}

function PrefRow(props: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer gap-3 border-b border-ink-100 pb-3 last:border-0 last:pb-0">
      <input
        type="checkbox"
        className="mt-1 h-4 w-4 shrink-0 rounded border-ink-300"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <span>
        <span className="font-medium text-ink-900">{props.label}</span>
        <span className="mt-0.5 block text-xs text-ink-500">{props.description}</span>
      </span>
    </label>
  );
}
