# dsh-docs-guard

[English](README.en.md) · [Русский](README.md) · **简体中文**

DeepSeek Harness 输入栏中的 **“文档”** 按钮：检查项目文档是否与代码一致，显示不一致的证据，并把文档更新到当前状态的任务交给代理。变更历史写入 `CHANGELOG.md`，不留在文档里。

没有斜杠命令，也不需要终端：点击按钮就是检查，点击“交给代理”后任务会发送到当前会话。

## 界面语言

面板标题栏中的 **EN → 中文 → RU** 切换会改变标签、状态、提示、按钮、检查名称和发给代理的任务文本。选择保存在浏览器中（`dsh-docs-guard.lang`），默认是英语。发现消息由宿主生成，仍然是俄语。

## 你能看到什么

- **按钮** — 位于输入栏右侧组，在模型选择和发送之间。红色数字圆圈 — 有多少处不一致；琥珀色 — 有多少条提示（例如某个服务没有在文档中提到）；绿色对勾 — 全部一致。
- **面板** — 检查项和发现列表：文件和具体行。底部有“重新检查”、“审计”和“交给代理”。
- **交给代理** — 发送的不是“修正文档”，而是证据包：哪些内容落后、在哪些文件、落后多少、日期和提交。再加规则：只写当前状态，历史写入 changelog，数字对照代码核对。
- **审计** — 即使没有机械性的不一致，代理也会逐个查看文档和卡片，把叙述与代码对照。这是发现语义过时（例如“五个模块”变成了六个）的唯一办法。
- **自动检查** — 代理结束回答后，插件询问宿主项目是否变化；如果变了，检查会自动运行，发现在图标上保留到修复为止。不会在工作上方弹出任何东西。

## 文档存放规范

项目只有一个 `docs/` 根目录。顶层分区是固定的，不会出现其他目录：

```text
docs/
  README.md          # 地图：指向所有文档的链接
  architecture.md    # 架构概览
  modules/           # 模块、服务、容器卡片
  operations/        # 启动、部署、恢复
  reference/         # 地址、变量、API
  agents/            # 给代理的说明
  plans/             # 当前计划
  adr/               # 决策（带日期）
  handoff/           # 交接（带日期）
  incidents/         # 复盘（带日期）
  ideas/             # 想法和草稿
  mockups/           # 原型和图片
```

`docs/` 根目录只允许 `README.md` 和 `architecture.md`；其他分区里放 `.md`；非 markdown 文件只允许放在 `mockups/`。文件名只能是小写拉丁字母、数字、连字符和点。

分区中的每个文档都必须有与分区对应的 YAML 头 `type:`：`module`、`operation`、`reference`、`agent`、`plan`、`adr`、`handoff`、`incident`、`idea`、`mockup`。`modules/`、`operations/` 和 `reference/` 中的文档还必须有非空的 `sources:` 列表 — 卡片具体描述什么。每个顶层代码目录都至少要被一张卡片的 `sources:` 覆盖，或在 `.docs-guard.json` 中明确排除。

`docs/README.md` 是地图：`docs/` 中除地图本身外的每个 `.md` 文档都必须有链接。日期和历史允许出现在带日期的产物（`plans/`、`ideas/`、`adr/`、`handoff/`、`incidents/`、`mockups/`）和带日期的文件中；当前状态的描述里没有。

### 每个文档的标题头

`docs/` 下每个 `.md` 文档的最开头（如果有 YAML 头，则在其后）用通俗的话回答三个问题，让人从开头几行就知道是不是要找的文件：

```md
**这是什么：** 行情采集器卡片。
**描述什么：** `collector` 如何获取和保存数据。
**为什么需要：** 了解数据从哪里来，以及出故障时改什么。
```

问题顺序固定；回答只占一行。检查会抓住缺失、空回答和过长回答（提示）。

### 什么算当前状态

只有 `architecture.md`、`modules/`、`operations/`、`reference/` 和 `agents/`。想法、计划、决策、交接、复盘和原型是产物：它们不必与代码一致，不能为了代码去“修”它们，也不能把它们改写成“现在是这样”。事实、来源和漂移检查只看当前状态的描述；产物只检查结构、标题头和链接。

## 卡片描述什么

模块、服务或容器卡片以 `sources:` 标题头开头 — 列出它描述的文件和目录。检查会比较卡片及其来源的历史：如果代码在卡片最后一次修改之后又变过，这张卡片几乎肯定描述的是过去的状态。

```md
---
sources:
  - collector/
  - docker-compose.yaml
---

# 容器 `tinvest-collector`
...
```

如果 `docs/modules/containers/` 中的卡片没有这种标题头 — 这是一条提示：这类文档的落后无法跟踪。新卡片的标题头由代理补上。

## 检查

这套检查对所有项目通用；没有可检查对象的检查会如实说“不适用”，不会编造不一致。

| 检查 | 发现什么 |
|---|---|
| 项目规则 | 是否有 `AGENTS.md` |
| 文档结构 | `docs/` 根目录里不允许的分区和文件、错误的文件名、缺少 `type:`/`sources:` |
| 文档标题头 | 没有“这是什么 / 描述什么 / 为什么需要”的回答、空回答或过长回答 |
| 架构对应 | 某个代码目录既没有卡片描述，也没有在 `.docs-guard.json` 中排除 |
| 文档地图 | `docs/README.md` 没有链接到某个文档 |
| 变更日志 | 今天的记录；有规则但缺少文件是一条发现 |
| 文档链接 | `*.md` 中的失效链接 |
| 文档中的历史 | 用过去状态代替当前状态 — 错误；单纯的日期 — 提示。带日期的产物（报告 `docs/reviews/2026-11-14-…`、交接 `docs/handoff/2026-11-22_…`）整体跳过：日期是内容的一部分，不是历史痕迹 |
| 环境变量 | `.env.example` 与 `AGENTS.md`：是否描述、声明、读取 |
| 代码中的地址 | 工作代码中写死的 IP、localhost、端口 |
| 无默认值的变量 | `os.environ.get(NAME, "默认值")`：默认值里是地址或端口 — 错误，其他值 — 提示 |
| 名称与数字 | compose 中的服务没有描述；文档里有代码里没有的端口；文档里有代码里没有的变量 |
| 容器卡片 | 空卡片以及指向不存在目标的链接 |
| 卡片与来源 | 来源代码在卡片之后变过（带日期和提交） |
| Python 环境 | 旧的系统 python、缺少 pyyaml |
| 代码与文档同步 | 代码改了，但文档和 changelog 没改：这是**错误**，不是提示 |
| 文档不落后于代码 | 上次修改文档之后又过了多少个代码提交 |

插件只读：不写文件、不提交、不调用会修改内容的 git 命令、不联网。

## 给代理的工具

插件注册 `docs_guard_check` 工具 — 代理可以在同一轮里自检。面板里的任务正是这样要求的：“修改后运行 docs_guard_check，直到没有不一致”。

## 项目配置（可选）

可以在项目根目录放一个 `.docs-guard.json`：

```json
{
  "ignore": ["docs/tinvest_api/", "gnome-connections-46.0/"],
  "disable": ["cards", "python"]
}
```

- `ignore` — 插件不查看的路径前缀：API 导出、外部带来的代码、归档目录。
- `disable` — 项目中不需要的检查 ID。

## 安装

包：`@mpinaev/dsh-docs-guard`，仓库：
<https://github.com/mpinaev/dsh-docs-guard>。

安装到 `web` profile 并在“插件”中启用 bundle `@mpinaev/dsh-docs-guard`：

```sh
dsh plugin --profile web add @mpinaev/dsh-docs-guard
```

安装后需要重启 `dsh web`（宿主部分在启动时读取），客户端部分在刷新页面时加载。`maxErrors` 设置在 profile 的 `cordis.patch.yml` 中，id 为 `docs-guard`；默认是 40。

本地开发时可以在 `~/.dsh/profiles/<profile>/cordis.patch.yml` 中加一行连接仓库：

```yaml
- insert:
    - id: docs-guard
      name: /absolute/path/to/dsh-docs-guard/index.js
      config:
        maxErrors: 40
```

## 兼容性

| DSH 版本 | 状态 |
|---|---|
| `0.3.0-rc.3` … `<0.4.0` | 支持 |
| `0.4.0-rc.1` … `<0.5.0` | 支持，`0.4.0-rc.2` 已在线验证 |

如果声明的范围不覆盖运行版本，DSH 会停用插件。范围声明在 `engines.dsh`。

## 工作原理

- `index.js` — 宿主：路由 `GET /docs-guard/api/check` 和工具 `docs_guard_check`。项目目录取自 `sessions.get(sessionId).header.cwd`；浏览器路径仅在会话卸载时作为后备。路由由服务标题头 `x-dsh-docs-guard`（只有 `client.js` 会发送）和同源检查保护。
- `checks.js` — 检查本身；对项目目录的纯函数。一次运行只遍历一次目录树、只读一次文件，卡片的提交历史用一次 `git log` 获取。
- `checks-worker.mjs` — 在单独线程中运行检查：遍历大项目不会占用宿主事件循环，界面和会话不会卡住。
- `client.js` — 按钮、面板和自动检查。注册在 `conversation.input.right` 槽位。面板用 portal 渲染，避免被输入框裁剪。“交给代理”和“审计”把任务放进输入框，并通过普通的 `inputActions.submit()` 发送；如果输入框里已有草稿，按钮会被禁用 — 不会覆盖别人的文字。

## 速度

报告按目录树指纹缓存：`HEAD`、`git status` 和（非 git 时）文件大小与修改时间。目录树没变时，重复运行只是读取已有报告（几分之一秒），而不是重新遍历项目。所以即使项目改了一整天，代理回答后的自动检查也几乎不花时间。

在 tinvest-hunter 上的测量（289 个 markdown 文件，约 292 个代码文件）：在单独进程中运行全部检查 — 修改前 4.4 秒，修改后 1.5 秒；修改前通过路由运行 — 40 秒，因为检查是在宿主事件循环里跑的。

## 不重启也能检查

```bash
cd dsh-docs-guard
npm test                           # smoke 和客户端 smoke
node --check client.js             # 客户端语法
```

`smoke.mjs` 创建临时项目（一致的、有差异的、有 git 历史的），检查发现和提示、宿主路由和 `docs_guard_check` 工具的注册，包括真实调用工具及其渲染、目录树指纹缓存以及修改文档后的缓存重置。

界面原型在仓库里 — `mockup.html` 和 `mockup.png`；它展示的是没有“审计”按钮的面板版本。

## 限制

- 只在 DSH Web profile 中工作（浏览器按钮）。
- “交给代理”只通过普通代理回合修改：插件自己不修改文件，所以修正会出现在会话历史中，可以核对。
- 脚本不读叙述：没有代码变化的语义过时只有“审计”能发现，所以它适合在发布前运行，而不是每次小改动后都运行。
- 会话忙时任务按钮禁用：任务不会在主人不知情的情况下排队。
