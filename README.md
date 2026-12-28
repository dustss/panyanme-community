# 攀岩么 · 把岩壁上的一条线分享给朋友

拍下整面岩壁，在照片上点出你要爬的岩点。选中的点保留原色，其余部分变暗。朋友拿到图，能看清每个手点和脚点，也能看出它们在墙上的位置。

**[打开岩点高亮体验](https://dustss.github.io/panyanme-community/)**　·　[用自己的照片试试](https://github.com/dustss/rock-sam-highlighter)　·　[分享一条线](https://github.com/dustss/panyanme-community/issues/new/choose)　·　[MIT 许可证](LICENSE)

[![左边在同一张岩壁照片上逐个点选，右边七颗粉色岩点依次亮起。黑色岩点会出现白色轮廓。](docs/assets/hold-demo.gif)](https://dustss.github.io/panyanme-community/)

试试[这道小题](https://dustss.github.io/panyanme-community/#rose-1110111)。右侧少了一颗粉点，你能补上吗？回到原图，点一下两颗相邻粉点中靠左的那颗。旁边那颗会保持亮着。

## 一张照片能标几条线？

[黑线](https://dustss.github.io/panyanme-community/#ink)和[爱心线](https://dustss.github.io/panyanme-community/#heart)来自同一面墙。黑色岩点压在暗背景上容易看漏，所以编辑器会沿轮廓加一圈白边。再试试[绿线](https://dustss.github.io/panyanme-community/#mint)，找找三角体上那颗小脚点。

- **在线体验**可以回放、逐点切换、下载 PNG，也能把当前选点复制成链接。三张示范墙照的分割结果已用 MobileSAM 算好，浏览器实时合成，无需登录或上传照片。
- **自己的照片**可以用[独立工具](https://github.com/dustss/rock-sam-highlighter)在本地处理。你决定哪些点属于这条线，模型根据每次点击找边界。遇到阴影、镁粉或连在一起的点，请核对结果。
- **社区编辑器**登录后打开「新建线路」，选择岩壁图，至少选 5 个点。点错可以再点一次、撤销上一个或用「擦除误选」。确认线路图片后填写岩馆、难度和线路信息。同一张照片还可以继续标下一条线。

## 给岩友、定线员和开发者

岩友可以按城市、岩馆和难度找线，记下尝试与完攀，交流文字、图片或视频解法。定线员可以集中管理换线前后的线路。开发者可以复用岩点高亮，或搭一套自己的社区。

| 想做什么 | 从哪里开始 |
| --- | --- |
| 只想看点选如何工作 | [逐点重放说明](examples/README.md) · [点选坐标](examples/clicks.json) |
| 改进边界、遮罩、黑点描边 | [分割服务](vision_service/app/server.py) · [前端合成](frontend/src/utils/rocksamHighlightComposite.ts) |
| 接入自己的编辑器 | [选点界面](frontend/src/components/RockSamImageEditor.tsx) · [鉴权代理](backend/app/api/rocksam_proxy.py) |
| 搭社区或做客户端 | [React](frontend) · [FastAPI](backend) · [iOS 和 Android](mobile) · [微信小程序](https://github.com/dustss/panyanme) |

## 在本机运行

只看演示可以在仓库根目录执行 `python3 -m http.server 8080 --bind 127.0.0.1 --directory docs`，然后打开[本地体验页](http://127.0.0.1:8080/)。

运行完整社区需要 Git、Docker Compose v2、Node.js 22、Bash 和 OpenSSL。以下命令适用于 macOS、Linux 或 WSL。

```bash
git clone https://github.com/dustss/panyanme-community.git
cd panyanme-community
bash scripts/init-local.sh
docker compose up -d --build db backend
cd frontend
npm ci
npm run dev -- --host 127.0.0.1
```

打开[本机社区](http://127.0.0.1:5173)，首次启动会迁移空数据库并载入 3 家示例岩馆、8 条线路。可用 `xiaobai` 登录，随机生成的本机密码保存在仓库根目录 `.env` 的 `DEMO_PASSWORD` 字段中。已有 `.env` 会保留。请勿分享这个文件。

需要用自己的照片创建线路时，在仓库根目录另开一个终端。

```bash
docker compose up -d --build vision
docker compose ps
```

首次启动需联网获取 MobileSAM 和 CLIP 权重。等 `vision` 显示 `healthy` 后再上传。只启动 db 和 backend 可浏览与测试，上传校验和分割依赖 vision。停止本机服务用 `docker compose down`，数据库卷保留。

### 自己部署时

- Compose 文件用于本地开发。对外部署前关闭 `AUTO_SEED`，使用独立数据库和随机密钥，配置 HTTPS、允许的主机、存储与隐私条款。请勿把开发数据库带上线。
- 创建岩馆时的地图选点需在 `frontend/.env.local` 设置自己的 `VITE_BAIDU_MAP_AK`。可选的服务端地图和微信登录配置见 [backend/.env.example](backend/.env.example)。使用 Compose 时，把服务端变量写入根目录 `.env`。仅把浏览器可见的配置写进 `VITE_` 变量。
- 开源版不带生产数据、用户上传、云端运维脚本、签名文件或模型权重。地区边界默认按需获取，可自行提供有授权的离线 GeoJSON。微信、小程序业务域名、对象存储与地图服务需按自己的环境配置。

## 欢迎分享和改进

如果一张高亮图帮你讲清楚了某个动作，欢迎把图和[体验链接](https://dustss.github.io/panyanme-community/)一起发给岩友。也欢迎岩馆用自己的照片做线路图，把碰到的问题或改进方式写在 [Issues](https://github.com/dustss/panyanme-community/issues/new/choose) 里。

最有帮助的反馈是一张能公开的局部图、你点的位置和期望亮起的范围。请先取得照片授权，避开人脸、昵称和定位信息。[贡献指南](CONTRIBUTING.md)里有复现和提交流程。

原创代码采用 [MIT](LICENSE)。欢迎使用、修改、商用和再分发，请保留许可证与版权声明。示范照片、标识、第三方组件和模型权重的使用范围见 [NOTICE.md](NOTICE.md)。

*Panyanme is an open-source climbing community. [Try interactive hold highlighting](https://dustss.github.io/panyanme-community/) or [run the standalone tool](https://github.com/dustss/rock-sam-highlighter) with your own wall photos.*
