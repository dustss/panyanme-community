"""rocksam: 攀岩墙图片分割与岩壁判别的核心算法。

来自原 `rock_sam` 项目，为 indoorclimbing_web 自带的本地视觉服务保留以下三个模块：

- ``io``: 图片读取 + EXIF 摆正 + 长边缩放
- ``segment``: SAM / Mobile-SAM 交互式单点分割（``SamInteractiveSegmenter``）
- ``vision_clip``: CLIP zero-shot 「是否岩壁」评分（``ClimbingWallClassifier``）

不引入原项目的 pipeline / color / match / visualize（线下脚本/Notebook 用）。
"""

__all__: list[str] = []
