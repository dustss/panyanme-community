# 重放一组真实点选

打开[粉线](https://dustss.github.io/panyanme-community/#rose)并点「逐点回放」。七次点选都在同一张墙照上完成。数字对应演示中的点击顺序，攀爬时可以有不同解法。

1. [clicks.json](clicks.json) 用原图左上角为坐标原点，按像素记录四组点选。照片仅保留示范岩壁区域。
2. [replay.py](replay.py) 用本仓视觉服务的点击处理函数在 CPU 上逐点调用 MobileSAM，并保存每个选区的边界框和游程编码。每条线开始前先清空选择。
3. [demo.js](../docs/demo.js) 把当前选区取并集，再调用[社区编辑器的同一份合成代码](../frontend/src/utils/rocksamHighlightComposite.ts)。未选区转为灰度并保留 45% 亮度。黑线额外加白色外轮廓。
4. 在演示里点「复制当前选点链接」。例如 `#rose-1110111` 表示粉线第 4 个点未选，其余都选中。链接只记录示例名称和选点状态。

## 重新生成

在仓库根目录运行，建议用 Python 3.11 或 3.12 和 Node 22。模型权重需按各自条款单独下载。生成脚本会覆盖 `docs/holds.js` 与 `docs/composite.js`，不同依赖版本可能有少量边缘差异。

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r vision_service/requirements.txt
bash vision_service/scripts/download_models.sh
python examples/replay.py
npm ci --prefix frontend
frontend/node_modules/.bin/esbuild frontend/src/utils/rocksamHighlightComposite.ts --target=es2020 --format=iife --global-name=ClimbHolds --outfile=docs/composite.js
python3 -m http.server 8080 --bind 127.0.0.1 --directory docs
```

打开[本地页面](http://127.0.0.1:8080/)，检查粉线两颗相邻岩点能否单独开关、黑色轮廓是否连续，以及切换爱心线后原图是否保持不变。演示只包含示例岩点。任意位置推理与擦除需使用[本地独立工具](https://github.com/dustss/rock-sam-highlighter)或社区编辑器。
