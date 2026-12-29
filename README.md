# TideBoard
Music-driven storyboard and previsualization editor

## 潮汐 · 音乐分镜台 v0.1

[查看单文件原型](legacy/v0.1/TideBoard.html) · [下载 HTML 源文件](https://raw.githubusercontent.com/CCCGshovel/TideBoard/main/legacy/v0.1/TideBoard.html)

保存 HTML 后用桌面版 Chrome 或 Edge 打开，也可以下载仓库 ZIP，解压后双击 `legacy/v0.1/TideBoard.html`。无需安装依赖或启动服务。

1. 按空格预演，左右键逐帧查看。内置练习有 12 镜，包含 9 张编号测试卡、两个文字占位和一段 5 秒无声 WebM。全长 535 帧，24 fps，终点 00:22:07（分、秒、帧）。
2. 拖入音乐，选择保留分镜或新建时间轴。在镜头中间按 S 切镜，拖动切点调整时长。选中镜头后写草稿、替换图片或视频。
3. 用 Ctrl+S 保存工程。确认文件下载完成后再退出。下次用「打开工程」载入 `.tide`，也可以直接拖入。需要与提示词助手协作时，选「复制本镜给 Agent」或「导出分镜稿」。

### 版本边界

这是多轨改造前的基线。支持单段配乐、单列镜头、静音视频预演和镜头内词句。暂不支持多轨混音、成片渲染或 Adobe 工程导出。修改只在浏览器内存中保留，请主动保存。

公开样例替换了原始分镜文字和媒体，保留原版界面、编辑逻辑、镜号、切点和 TIDE1 保存格式。原有工程可直接载入。`.tide` 包含完整源素材和导演稿，默认由 Git 忽略。请将私人素材放在仓库外或 `local-media/` 下。

### 自检

可选用 Node.js 22 或以上在仓库根目录执行 `node legacy/v0.1/smoke.cjs`。脚本用模拟的浏览器接口检查示例、切镜、合并、撤销及工程往返。实际音画同步、解码和交互需在浏览器中确认。
