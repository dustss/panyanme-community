import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { GymForm } from "../components/forms/GymForm";
import { Loading, ErrorBlock } from "../components/Loading";
import { deleteGym, listGyms } from "../api/gyms";
import { useAuth } from "../auth/AuthContext";
import type { GymOut, UserOut } from "../types";

function canManageGym(user: UserOut | null, gym: GymOut): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return gym.created_by.id === user.id || gym.viewer_is_gym_admin;
}

function canDeleteGym(user: UserOut | null, gym: GymOut): boolean {
  if (!user) return false;
  if (user.role === "admin") return true;
  return gym.created_by.id === user.id;
}

type GymManagementProps = {
  /** 移动端 Tab 内嵌：无全站 Header/Footer */
  shell?: boolean;
  /** 仅新建表单（手机端 /gyms/new）：不拉取、不展示岩馆列表，成功后回岩馆 Tab */
  createOnly?: boolean;
};

export function GymManagement({ shell = false, createOnly = false }: GymManagementProps) {
  const nav = useNavigate();
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const isAdmin = hasRole("admin");

  const list = useQuery({
    queryKey: ["manage-gyms", isAdmin],
    queryFn: () => listGyms(undefined, { managed_by_me: !isAdmin }),
    enabled: !createOnly,
  });

  const del = useMutation({
    mutationFn: (id: string) => deleteGym(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["manage-gyms"] });
      qc.invalidateQueries({ queryKey: ["gyms"] });
      qc.invalidateQueries({ queryKey: ["my-gyms"] });
      qc.invalidateQueries({ queryKey: ["cities"] });
    },
    onError: (e: { detail?: string }) => {
      window.alert(e?.detail || "删除失败");
    },
  });

  const handleCreated = () => {
    qc.invalidateQueries({ queryKey: ["manage-gyms"] });
    qc.invalidateQueries({ queryKey: ["nearby-gyms"] });
    if (createOnly) {
      nav("/gyms");
    }
  };

  const inner = (
    <div className={shell ? "px-4 py-4" : "mx-auto w-full max-w-3xl flex-1 px-4 py-4 md:py-6"}>
      <Link
        to={createOnly || shell ? "/gyms" : "/"}
        className="text-xs text-ink-500 hover:text-ink-900"
      >
        {createOnly || shell ? "← 返回岩馆列表" : "← 返回浏览"}
      </Link>
      <h1 className="mt-3 text-xl font-semibold">
        {createOnly ? "新建岩馆" : "岩馆管理"}
      </h1>
      <p className="mt-1 text-xs text-ink-500">
        {createOnly
          ? "通过地图选点填写岩馆信息；创建成功后将返回附近岩馆列表。"
          : isAdmin
            ? "管理员可查看、编辑、删除全部岩馆（无下属线路时才可删除）。"
            : "这里列出你创建的岩馆，以及你被指定为岩馆管理员（非创建者）的岩馆；新建岩馆的每日次数限制见站内规则。仅创建者或站点管理员可删除空馆。"}
      </p>

      {!createOnly && (
        <section className="mt-6 rounded-2xl border border-ink-200 bg-white p-4 md:p-5">
          <h2 className="text-sm font-semibold text-ink-900">岩馆列表</h2>
          {list.isLoading && <Loading />}
          {list.isError && <ErrorBlock message="加载岩馆列表失败" />}
          {list.data && list.data.length === 0 && (
            <p className="mt-4 text-sm text-ink-500">暂无岩馆。</p>
          )}
          <ul className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {list.data?.map((g) => {
              const can = canManageGym(user, g);
              const canDel = canDeleteGym(user, g);
              return (
                <li key={g.id} className="rounded-xl border border-ink-200 p-3">
                  <div className="text-sm font-semibold">{g.name}</div>
                  <div className="text-xs text-ink-500">{g.city}</div>
                  {isAdmin && (
                    <div className="mt-1 text-[11px] text-ink-400">
                      创建 @{g.created_by.username}
                    </div>
                  )}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Link to={`/?city=${encodeURIComponent(g.city)}&gym_id=${g.id}`} className="btn text-xs">
                      在首页查看
                    </Link>
                    {can && (
                      <>
                        <Link to={`/gyms/${g.id}/edit`} className="btn text-xs">
                          编辑
                        </Link>
                        {canDel && (
                          <button
                            type="button"
                            className="btn btn-danger text-xs"
                            disabled={del.isPending}
                            onClick={() => {
                              if (
                                window.confirm(
                                  "确定删除此岩馆？仅当该岩馆下没有任何线路时才能删除。"
                                )
                              ) {
                                del.mutate(g.id);
                              }
                            }}
                          >
                            删除
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section
        className={[
          "rounded-2xl border border-ink-200 bg-white p-4 md:p-6",
          createOnly ? "mt-4" : "mt-8",
        ].join(" ")}
      >
        {!createOnly && <h2 className="mb-1 text-sm font-semibold text-ink-900">新建岩馆</h2>}
        <p className="mb-4 text-xs text-ink-500">
          {createOnly ? "提交后将返回岩馆列表。" : "提交后列表会自动刷新。"}
        </p>
        <GymForm onCreated={handleCreated} />
      </section>
    </div>
  );

  if (shell) {
    return inner;
  }

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="flex-1">{inner}</main>
      <Footer />
    </div>
  );
}
