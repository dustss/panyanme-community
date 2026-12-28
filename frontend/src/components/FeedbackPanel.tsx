import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { submitFeedback } from "../api/feedback";
import { describeApiFailure } from "../api/client";

const CATEGORIES = ["", "Bug", "功能建议", "内容与数据", "账号与权限", "其它"] as const;

export function FeedbackPanel() {
  const { user, hasRole } = useAuth();
  const isAdmin = hasRole("admin");
  const [category, setCategory] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    if (!user) return setErr("请先登录后再提交反馈。");
    if (!subject.trim()) return setErr("请填写概要。");
    if (!body.trim()) return setErr("请填写具体问题描述。");
    setBusy(true);
    try {
      const r = await submitFeedback({
        category: category || null,
        subject,
        text: body,
      });
      setMsg(`提交成功（编号 ${r.id.slice(0, 8)}…），我们会尽快处理。`);
      setSubject("");
      setBody("");
      setCategory("");
    } catch (ex: unknown) {
      setErr(describeApiFailure(ex, "提交失败"));
    } finally {
      setBusy(false);
    }
  };

  if (isAdmin) {
    return (
      <div className="rounded-xl border border-ink-100 bg-ink-50/50 p-4 text-sm text-ink-600">
        <p>
          管理员账号用于处理用户提交的问题，请前往「用户反馈」后台查看与处理，无需在此填写反馈表单。
        </p>
        <Link to="/admin/feedback" className="btn btn-primary mt-4 inline-flex text-xs">
          打开用户反馈后台
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label text-xs">类型（可选）</label>
        <select
          className="input text-sm"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          <option value="">— 请选择 —</option>
          {CATEGORIES.slice(1).map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className="label text-xs">概要 *</label>
        <input
          className="input text-sm"
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={200}
          placeholder="一句话说明问题或建议"
        />
      </div>
      <div>
        <label className="label text-xs">详情 *</label>
        <textarea
          className="input min-h-[160px] text-sm"
          value={body}
          onChange={(e) => setBody(e.target.value)}
          maxLength={8000}
          placeholder={
            "复现步骤、期望行为、浏览器与设备、相关线路链接等。\n示例：Chrome / iPhone · 路径：首页 → …"
          }
        />
        <div className="mt-1 text-right text-[11px] text-ink-400">{body.length} / 8000</div>
      </div>
      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">{err}</div>
      )}
      <button type="submit" disabled={busy} className="btn btn-primary text-xs">
        {busy ? "提交中…" : "提交反馈"}
      </button>
    </form>
  );
}
