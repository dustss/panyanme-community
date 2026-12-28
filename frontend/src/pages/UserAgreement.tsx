import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { SITE_NAME } from "../config/site";
import { applySeo } from "../utils/seo";

const LAST_UPDATED = "2026-07-01";

export function UserAgreement() {
  useEffect(() => {
    return applySeo({
      title: "用户协议",
      description: `${SITE_NAME} 用户协议：说明账号使用规范、内容发布规则与免责声明。`,
      path: "/terms",
    });
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-ink-50">
      <Header />
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-4 md:py-6">
        <nav className="text-xs text-ink-500">
          <Link to="/" className="hover:text-ink-900">
            首页
          </Link>
          <span className="mx-2 text-ink-300">/</span>
          <span>用户协议</span>
        </nav>

        <article className="mt-4 rounded-2xl border border-ink-200 bg-white p-5 sm:p-6">
          <h1 className="text-xl font-semibold text-ink-900">用户协议</h1>
          <p className="mt-2 text-xs text-ink-500">最后更新：{LAST_UPDATED}</p>

          <div className="prose-policy mt-6 space-y-6 text-sm leading-relaxed text-ink-800">
            <p>
              欢迎使用「{SITE_NAME}」（以下简称「本站点」）。注册或使用本站点服务前，请仔细阅读本协议。
              勾选同意并完成注册，即表示你已阅读、理解并接受本协议及
              <Link to="/privacy" className="font-medium text-ink-900 underline">
                《隐私政策》
              </Link>
              的全部内容。
            </p>

            <section>
              <h2 className="text-base font-semibold text-ink-900">1. 服务说明</h2>
              <p className="mt-2">
                本站点提供攀岩线路、岩馆信息的浏览与分享，以及打卡、完攀记录、Beta 分享、约爬等社区功能。
                公开内容可匿名浏览；互动与上传功能需注册并登录账号。
              </p>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">2. 账号与安全</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>你应提供真实、合法的信息注册账号，并妥善保管密码，不得转让或出借账号。</li>
                <li>你对账号下的全部操作负责；发现异常登录请及时修改密码并联系我们。</li>
                <li>我们有权对违反本协议或法律法规的账号采取限制、冻结或注销等措施。</li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">3. 用户内容与行为规范</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>你上传的文字、图片、视频等内容应合法、真实，不得侵犯他人权益。</li>
                <li>禁止发布违法、色情、暴力、骚扰、虚假或恶意引流等信息。</li>
                <li>你授予本站点在运营范围内展示、存储与传播你所发布内容的非独占许可。</li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">4. 免责声明</h2>
              <p className="mt-2">
                攀岩具有人身风险。本站点提供的线路难度、岩馆信息及用户分享内容仅供参考，
                不构成专业指导或安全承诺。请根据自身能力谨慎攀爬，并遵守岩馆现场规则。
                因使用本站点信息或参与攀岩活动产生的风险与损失，由你自行承担。
              </p>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">5. 协议变更与联系我们</h2>
              <p className="mt-2">
                我们可能适时更新本协议，更新后会在站点公布。继续使用服务即视为接受更新后的协议。
                如有疑问，请通过账号设置里的「问题反馈」联系站点维护者。
              </p>
            </section>
          </div>
        </article>
      </main>
      <Footer />
    </div>
  );
}
