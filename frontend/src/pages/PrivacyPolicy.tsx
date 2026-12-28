import { useEffect } from "react";
import { Link } from "react-router-dom";
import { Header } from "../components/Header";
import { Footer } from "../components/Footer";
import { SITE_NAME } from "../config/site";
import { applySeo } from "../utils/seo";

const LAST_UPDATED = "2026-05-31";

export function PrivacyPolicy() {
  useEffect(() => {
    return applySeo({
      title: "隐私政策",
      description:
        `${SITE_NAME} 的隐私政策：说明账号、位置、照片/视频、Cookie 等信息的收集、用途、存储与删除方式。`,
      path: "/privacy",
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
          <span>隐私政策</span>
        </nav>

        <article className="mt-4 rounded-2xl border border-ink-200 bg-white p-5 sm:p-6">
          <h1 className="text-xl font-semibold text-ink-900">隐私政策</h1>
          <p className="mt-2 text-xs text-ink-500">最后更新：{LAST_UPDATED}</p>

          <div className="prose-policy mt-6 space-y-6 text-sm leading-relaxed text-ink-800">
            <p>
              「{SITE_NAME}」（以下简称「本站点」）由该实例的站点维护者运营。本政策说明我们如何处理与你使用本站点相关的个人信息。
              浏览公开线路与岩馆信息无需登录；注册登录后的互动、上传等功能会涉及更多数据处理。
            </p>

            <section>
              <h2 className="text-base font-semibold text-ink-900">1. 我们收集的信息</h2>

              <h3 className="mt-4 font-medium text-ink-900">1.1 账号与资料</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  <strong>注册与登录：</strong>用户名、密码（仅以不可逆哈希形式存储，明文密码不会被保存）、昵称；可选的个人简介。
                </li>
                <li>
                  <strong>个人资料：</strong>头像图片、已解锁/装备的装扮项、等级与经验值等站内成长数据。
                </li>
                <li>
                  <strong>互动与行为：</strong>线路完成/尝试/评论、岩馆打卡记录、关注关系、攀爬计划、挑战参与、成就、站内通知及通知偏好、问题反馈内容等。
                </li>
                <li>
                  <strong>上传者内容：</strong>若你创建岩馆或线路，还会保存你提交的文字、图片及编辑元数据；这些内容可能与你的账号关联展示。
                </li>
              </ul>

              <h3 className="mt-4 font-medium text-ink-900">1.2 位置信息</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  <strong>浏览器定位：</strong>仅在你主动使用「附近岩馆」、打卡时授权定位、或类似需计算距离的功能时，我们会读取你设备提供的经纬度，用于查询附近岩馆、估算到店距离或发放到店奖励。未经你授权，我们不会后台持续追踪位置。
                </li>
                <li>
                  <strong>打卡时的位置：</strong>若打卡时提供了坐标，我们可能保存当次打卡的经纬度、与岩馆的距离等字段，用于验证到店与展示统计；不提供坐标也可完成基础打卡。
                </li>
                <li>
                  <strong>IP 粗定位：</strong>未登录浏览首页时，我们可能根据请求 IP 粗略推断默认城市以改善浏览体验。该 IP 仅用于当次请求，不会作为长期位置档案单独入库。
                </li>
              </ul>

              <h3 className="mt-4 font-medium text-ink-900">1.3 照片与视频</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  <strong>头像：</strong>你上传的头像经压缩后存储于服务器（或对象存储），并在你的个人主页等处展示。
                </li>
                <li>
                  <strong>线路与岩馆图片：</strong>上传者发布的线路主图、岩馆相关图片等，用于公开展示与检索。
                </li>
                <li>
                  <strong>Beta 媒体：</strong>你在评论/互动中上传的图片或短视频，用于展示攀爬 Beta；处理完成后存储于服务器或云对象存储，并可能生成缩略图。
                </li>
              </ul>

              <h3 className="mt-4 font-medium text-ink-900">1.4 Cookie 与类似技术</h3>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  <strong>登录 Cookie：</strong>登录成功后，我们会设置 HttpOnly 的会话 Cookie，用于识别已登录状态。Cookie 采用 SameSite=Lax；生产环境默认启用 Secure。
                </li>
                <li>
                  <strong>用途：</strong>维持登录、保护账号安全、配合速率限制与滥用防护。本站点不使用第三方广告追踪 Cookie。
                </li>
                <li>
                  <strong>本地缓存：</strong>浏览器可能缓存部分静态资源或前端临时数据（例如附近岩馆页的定位缓存），仅用于改善体验，不包含可单独识别身份的第三方广告标识。
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">2. 我们如何使用信息</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>提供账号注册、登录、资料管理与站内互动功能；</li>
                <li>展示、检索与推荐攀岩线路、岩馆及相关 UGC 内容；</li>
                <li>计算附近岩馆、打卡奖励、挑战进度与成长体系；</li>
                <li>发送站内通知（可在通知偏好中关闭部分类型）；</li>
                <li>处理用户反馈、维护服务安全、防止滥用与欺诈；</li>
                <li>改进产品体验并进行必要的运维与故障排查。</li>
              </ul>
              <p className="mt-2">
                我们不会将你的个人信息出售给第三方。除法律法规要求、保护用户与站点安全、或经你明确同意外，我们不会向无关第三方共享可识别你身份的信息。
              </p>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">3. 信息存储与保留</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  <strong>数据库：</strong>账号、互动、打卡、关注、通知等结构化数据存储于 PostgreSQL 数据库，托管在站点运维所使用的云服务器环境中。
                </li>
                <li>
                  <strong>文件与媒体：</strong>头像、线路图片、Beta 媒体等文件存储于服务器本地目录或云对象存储（视部署配置而定），并通过 HTTPS 提供访问。
                </li>
                <li>
                  <strong>日志：</strong>服务器可能记录访问日志、错误日志及安全相关事件（如登录失败），用于运维与安全审计；日志保留时间遵循运维需要并尽量最小化。
                </li>
                <li>
                  <strong>保留期限：</strong>在你使用服务期间我们会持续保留相关数据；账号注销或你依法提出删除请求后，我们会删除或匿名化可删除的数据，法律另有规定或技术上必须保留的除外。
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">4. 你的选择与删除方式</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  <strong>浏览不登录：</strong>公开内容可匿名浏览，无需提供账号信息。
                </li>
                <li>
                  <strong>位置授权：</strong>可在浏览器或系统中随时关闭对本站点的定位权限；关闭后距离相关功能可能不可用，但不影响基础浏览。
                </li>
                <li>
                  <strong>退出登录：</strong>在站点内退出登录会清除会话 Cookie。
                </li>
                <li>
                  <strong>注销账号：</strong>登录后前往
                  <Link to="/my/settings" className="mx-1 font-medium text-ink-900 underline">
                    账号设置
                  </Link>
                  可申请永久注销。注销后账号、互动记录、打卡、关注等个人数据将一并删除且无法恢复。若你名下仍有创建的岩馆或线路，需先转交或删除后再注销。
                </li>
                <li>
                  <strong>管理员账号：</strong>站点管理员账号不可自助注销，请联系维护者处理。
                </li>
                <li>
                  <strong>其它请求：</strong>如需导出、更正或删除特定数据，可通过下方联系方式与我们联系，我们会在合理期限内答复。
                </li>
              </ul>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">5. 未成年人</h2>
              <p className="mt-2">
                本站点主要面向具备完全民事行为能力的用户。若你是未成年人，请在监护人同意与指导下使用，并由监护人帮助阅读本政策。
              </p>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">6. 政策更新</h2>
              <p className="mt-2">
                我们可能适时更新本政策；重大变更会在站点内适当位置提示。更新后的政策自发布之日起生效，页首「最后更新」日期会同步修改。
              </p>
            </section>

            <section>
              <h2 className="text-base font-semibold text-ink-900">7. 联系我们</h2>
              <p className="mt-2">
                如对本政策或个人信息处理有疑问，可通过以下方式联系站点维护者：
              </p>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  站内反馈：登录后可在
                  <Link to="/my/settings#feedback" className="mx-1 font-medium text-ink-900 underline">
                    问题反馈
                  </Link>
                  页面提交
                </li>
              </ul>
            </section>
          </div>
        </article>
      </main>
      <Footer />
    </div>
  );
}
