# AGY Cat Pet（AI 编程助手悬浮桌宠）

[English README](./README.md)

<p align="center">
  <img src="./assets/demo.gif" alt="AGY Cat Pet 演示动画" width="680" />
</p>

一款轻量、100% 开源（MIT）的 macOS 透明悬浮桌宠：固定停靠在聊天框正上方，实时响应 **Antigravity**、**Claude Code** 和 **OpenAI Codex CLI** 的每一步操作。

### 核心特性
- **纯代码 3D 骨架 + 2D SDF 融合渲染**：零精灵图、零外部音频素材。22° 俯视 3D 骨架投影 → 2D 有向距离场 Smooth-Min 平滑融合 → Marching Squares 提取等值线生成贴纸白边与毛色剪影 → 2.5D 深度内轮廓线与球面 3D 眼睛。
- **内置 7 种原创动物**：小黑猫、橘猫、小棕狗、巴哥犬、腊肠犬、金丝熊仓鼠、灰兔——各自拥有独立体型/耳朵/尾巴、专属叫声气泡（`MEOW!`、`WOOF!`、`ARF!`、`RUFF!`、`SQUEAK!`、`THUMP!`）与 WebAudio 合成音效。
- **全部 11 组互动动作**：走/跑、左爪拍、右爪拍、双爪拍、拉毛线伸懒腰、思考加载圈、打滚、叫声气泡、轻晃呼噜（狗摇尾/仓鼠洗脸/兔子开心跳）、剧烈晃动晕倒冒星星、空闲三段自动入睡（`sit → lieDown → sleep Zzz`）。
- **macOS 原生透明浮窗**：基于 AppKit `NSPanel` + 透明 `WKWebView`，支持全屏 Space、空白处 100% 鼠标穿透、支持仅跟随 Antigravity / 跟随终端与 IDE（适配 Claude Code & Codex）/ 始终置顶三种模式，并支持开机自启。

### 一键安装（macOS）

需要 macOS 13+、Xcode 命令行工具（`swiftc`）与 `python3`：

```bash
git clone https://github.com/AspirinMrmi/agy-cat-pet.git
cd agy-cat-pet

# 默认安装 Antigravity 插件并启动桌宠
./install.sh

# 一键同时接入 Antigravity + Claude Code + Codex CLI
./install.sh --all
```

> `install.sh` 会在本机直接用 `swiftc` 编译原生二进制，无需 Apple 开发者证书签名，也不会触发 macOS Gatekeeper 拦截。

### 多 Agent 接入说明
三个客户端共用 [adapters/common/pet_bridge.py](./adapters/common/pet_bridge.py)，统一将生命周期事件写入 `~/.cache/agy-cat-pet/event.json`：
- **Antigravity**：`./install.sh` 自动安装到 `~/.gemini/config/plugins/cat-pet/`。
- **Claude Code**：运行 `./install.sh --claude-code` 自动合并 Hooks 到 `~/.claude/settings.json`（会先生成 `.json.bak` 备份）。
- **Codex CLI**：运行 `./install.sh --codex` 自动追加 `notify` 到 `~/.codex/config.toml`；菜单栏里可将 **Dock & Visibility** 切换为 *Follow Antigravity / Terminal / IDE* 以跟随你的终端窗口。

### 动作与交互速查
- **拖动小猫**（按住移动 > 8px）：自由调整相对窗口的停靠位置并自动保存。
- **拖动金色毛线球**：触发伸懒腰扑毛线球；单击/右键/中键小猫触发左右/双爪拍并可拍飞毛线球；双击叫唤；滚轮打滚；轻轻左右晃鼠标撸猫，剧烈晃动会晕倒冒星星。
- **顶部菜单栏猫头图标**：随时切换 7 种动物、测试全部 11 组动作、开关音效、切换跟随模式、锁定位置、开机自启或复位。

### 运行测试与卸载

```bash
./tests/run_tests.sh
./uninstall.sh
```

### 致谢与协议
交互灵感致谢经典桌宠 *oneko* 与 `@bitan_builds` 的创意展示；本仓库的全部渲染引擎、动画曲线、合成音效与 macOS 宿主机代码均为净室原创编写，采用 [MIT License](./LICENSE) 开源。
