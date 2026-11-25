# `dsh-guga-plugin` 项目计划书（纯客户端 · 0 后端改动版）

> [!IMPORTANT]
> **结论：完全可以不改动咕嘎中转站任何一行后端代码。**
> 经逐一核对 [api-router.go](file:///D:/Others/Codex/GUGAssh/worktrees/console-production/router/api-router.go)、[access_token_routes.go](file:///D:/Others/Codex/GUGAssh/worktrees/console-production/middleware/access_token_routes.go) 与 [token.go](file:///D:/Others/Codex/GUGAssh/worktrees/console-production/controller/token.go)，咕嘎线上版本（`guga-console-20261124-delete-audit`）已原生具备实现本插件所需的全部接口（权限化访问令牌 PAT、分组令牌自动管理、实时定价、分时模型统计与逐条调用日志），**对线上中转站零侵入、零运维风险**。

---

## 一、不改后端如何实现三大核心能力？

### 1.1 咕嘎账号登录（兼容 Turnstile 防护与 GitHub 第三方登录）

由于线上 `/api/user/login` 启用了 Cloudflare Turnstile 人机验证（`turnstile_check: true`），插件不直接用后台脚本明文撞登录接口，而是提供 **「双模式无损接入 + 单 Key 兜底」**：

1. **主推全平台通用模式：引导式「系统访问令牌 (`pat_...`)」一键连接**
   - 用户在 DSH 设置页点击 **「前往咕嘎授权获取访问令牌」** → 系统浏览器直接打开 `https://api.gugugagaapi.xyz/console/personal`（复用浏览器已有登录态，或正常通过密码+Turnstile / GitHub 登录 / 2FA）。
   - 按界面提示创建一枚勾选了 `profile:read`、`wallet:read`、`usage:read`、`api_key:read/write/reveal` 的访问令牌（`pat_...`）粘贴回插件即可。
   - **优势**：100% 走咕嘎原生安全审计体系（[access_token.go](file:///D:/Others/Codex/GUGAssh/worktrees/console-production/controller/access_token.go)），**长期有效不掉线**（无网页 Session 15 分钟过期烦恼），桌面端、Web 端、远程服务器通用。
2. **DSH 桌面端专属丝滑模式（可选增强）：内嵌可视登录窗口**
   - 在 DSH Desktop（Electron 环境）下，可点击 **「桌面弹窗登录」** 打开官方登录页，由用户在可见窗口内本人完成登录（含 Turnstile / GitHub OAuth），自动建立同源刷新会话（连接后连套餐包 `/api/packages/self` 也可直读）。
3. **极简兜底模式：直接绑定单把 `sk-...` 密钥（含套餐卡专属 Key）**
   - 若用户只想用某把现成的 `sk-...` 或套餐包专属 Key，直接粘贴即可对话，并通过现成 `GET /api/usage/token/` 读取余额。

### 1.2 不改 `distributor.go`，如何自由秒切 19+ 个分组？

咕嘎当前后端按每把 `sk-...` 令牌自身的 `Group` 字段路由渠道（每用户上限高达 `1000` 把令牌，见 `token_setting.go`）。插件在后台采用 **「按需懒加载分组密钥池（Lazy Per-Group Token Pool）」**：

- 用户在对话栏三级选择器切到某分组（例如 `Claude-1x`、`GPT-0.2x`、`Gemini-按次` 或 `福利渠道`）并发起对话时：
  1. 插件先查内存缓存与用户令牌列表（`GET /api/token/`）是否已有 `[DSH] Claude-1x`；
  2. **已有** → 调 `POST /api/token/:id/key` 取出完整密钥并缓存复用；
  3. **没有** → 自动调 `POST /api/token/` 创建一把 `[DSH] Claude-1x`（无限额度、永不过期、`Group: "Claude-1x"`），立即用于请求！
- **同时原生支持咕嘎 `Auto` 智能分组**：可一键自动建/用 `[DSH] Auto` 令牌（配置 `Group: "auto"`, `RouteMode: "auto"`, `RoutePrefer: "price" | "quality"`）。
- **优势**：**不污染后台**（平时只用 3 个分组就只会有 3 把 `[DSH] ...` 令牌，不会一上来建 19 把空令牌），且**多会话同时调用不同分组零冲突**。

### 1.3 不加统计接口，如何查看详细数据与消耗？

直接复用咕嘎已对 `pat_...`（`usage:read` / `profile:read` / `wallet:read`）开放的现成接口（见 [access_token_routes.go](file:///D:/Others/Codex/GUGAssh/worktrees/console-production/middleware/access_token_routes.go#L119-L305)）：

| 数据维度 | 复用的咕嘎现成接口 | 展示内容 |
| --- | --- | --- |
| **站点线路与汇率** | `GET /api/status` | 自动识别 **CF 线路** (`api.gugugagaapi.xyz`) 与 **国内直连** (`HighSpeed.gugugagaapi.xyz`)、`CNY` 汇率 (`500000` quota/单位, `7.3`)、最新公告 |
| **分组目录与实时价格** | `GET /api/pricing` + `GET /api/user/self/groups` | 7 大分类、19+ 可用分组倍率、按量/分档表达式/按次计价、模型 `tags` 能力（`Reasoning`、`Vision`、`1M`） |
| **账户余额与总览** | `GET /api/user/self` + `GET /api/subscription/self` | 用户名、分组等级、当前可用余额 `¥`、历史累计消耗 `¥`、总请求次数、订阅状态（桌面会话模式下额外读取 `GET /api/packages/self` 套餐包余量） |
| **分时趋势与模型占比** | `GET /api/data/self` + `GET /api/log/self/stat` | 今日 / 近 7 天 / 近 30 天的消耗曲线、按模型花费排行与 Token 汇总 |
| **逐条调用明细（核心）** | `GET /api/log/self` | 最近调用记录表：时间、模型、**实际计费分组**、输入/输出/缓存命中 Tokens、单笔扣费 `¥`、耗时 `ms` |
| **兑换码核销** | `POST /api/user/topup` | 在插件设置页内直接输入兑换码充值到账 |

---

## 二、整体交互流程（0 后端改动架构图）

```mermaid
sequenceDiagram
    actor User as "用户 (DSH 桌面端 / Web)"
    participant UI as "插件前端 (设置页 & 三级选择器)"
    participant Host as "插件 Host (Cordis / 密钥池 / Wire)"
    participant Guga as "咕嘎中转站 (现有线上接口，0 改动)"

    User->>UI: 1. 连接咕嘎账号 (粘贴 PAT 访问令牌 / 桌面登录窗口)
    UI->>Host: POST /guga/connect
    Host->>Guga: GET /api/user/self & GET /api/pricing
    Guga-->>Host: 返回用户信息、余额、可用分组与模型清单
    Host->>Host: 加密存入 dsh-credentials，动态挂载 guga 模型供应商
    User->>UI: 2. 对话栏选择「模型 · 分组(含倍率) · 思考强度」并发消息
    Host->>Host: 检查本地密钥池是否有 [DSH] <目标分组> 的 sk-key
    opt 首次使用该分组
        Host->>Guga: GET /api/token/ 查找或 POST /api/token/ 自动创建该分组令牌
        Host->>Guga: POST /api/token/:id/key 获取完整 sk-key 并缓存
    end
    Host->>Guga: 3. 走所选线路 (HighSpeed 国内直连 / CF) 流式请求 /v1/* 或 /v1beta/*
    User->>UI: 4. 打开「设置 → 咕嘎 API」查看消耗与明细
    Host->>Guga: 并行拉取 /api/user/self + /api/data/self + /api/log/self
    Host-->>UI: 渲染人民币余额、日/周/月消耗图、模型/分组占比与调用明细表
```

---

## 三、功能清单（简约好用 + 咕嘎特色适配）

### 3.1 基础核心功能（MVP）

1. **清爽账号连接与资产卡**
   - 一键跳转咕嘎个人中心获取 PAT 连接（附带权限勾选小抄提示），支持桌面端弹窗登录与单 `sk-...` Key 兜底连接。
   - 实时展示用户名、账户可用余额（`¥`）、累计消耗（`¥`）、订阅/套餐状态、一键刷新与安全断开（断开时可选「仅断开本地」或「同时清理云端 `[DSH]` 令牌」）。
2. **对话输入栏「模型 → 分组 → 思考强度」三级选择器**
   - **去重模型列表**：参考 `dsh-neartoken`，同一模型跨多分组折叠为单行，支持实时搜索。
   - **分组与价格徽章**：展开二级分组菜单直观显示 `0.2x`、`0.8x 破甲`、`¥0.30/次`、`0x 免费` 及分组说明（如 `稳定不断联`、`官方渠道`）；换模型时智能记忆/就近匹配低倍率分组，支持 `Auto 智能路由`。
   - **思考强度（Effort）与四协议原生 Wire**：结合咕嘎 `/api/pricing` 的 `tags`（`Reasoning`、`Vision`、`1M`）自动推断上下文窗口、识图能力与思考档位（`low / medium / high / max`）；按模型自动走 Anthropic `/v1/messages`（自动打 4 处 `cache_control` 断点省钱）、Gemini `/v1beta`（透传 `thoughtSignature`）、OpenAI `/v1/responses` 或 `/v1/chat/completions`，全程携带 `sessionId` 会话亲和键提升缓存命中率。
3. **详细数据与消耗看板**
   - **时间窗口切换**：今日 / 近 7 天 / 近 30 天。
   - **核心指标卡**：窗口总花费（`¥`）、请求次数、总 Tokens、**缓存命中率徽章**。
   - **双维可视化**：时间趋势图 + 按模型 / 按分组消耗占比条。
   - **最近调用明细表**：支持分页与模型筛选，逐笔展示 `时间 | 模型 | 分组 | 输入/输出/缓存 Tokens | 花费 (¥) | 耗时`，账目一清二楚。

### 3.2 精选实用补充功能

- **双线路一键切换 + 实时延迟测速**：内置咕嘎官方 `国内直连 (HighSpeed.gugugagaapi.xyz)` 与 `Cloudflare (api.gugugagaapi.xyz)` 及自定义反代切换，显示实时 HTTP 延迟（如 `35ms`），自动记住最快线路。
- **模型白名单与分类快筛**：支持按 `Claude / OpenAI / Gemini / 国产 / 福利` 快速勾选常用模型隐藏冷门项，即时生效免重启。
- **单模型/分组连通性快测**：一键发 `max_tokens=8` 探测当前分组渠道是否秒回或排队。
- **站内快捷小工具**：内置兑换码充值核销框、一键打开网页充值/签到页、顶部单行可收起的咕嘎最新上新/降价公告条。

---

## 四、工程结构、开发阶段与发布计划

### 4.1 仓库目录结构（[dsh-guga-plugin](file:///C:/Users/Arfler/.t3/scratch/2026-11-25-github-dsh-b79803c5/dsh-guga-plugin)）

```text
dsh-guga-plugin/
├── cordis.patch.yml          # 注册浏览器端 UI 插件节点 (ui-guga-provider)
├── package.json              # DSH bundle 配置、peerDependencies、exports
├── tsdown.config.ts          # 打包 lib/index.js (Node ESM) 与 lib/client.js (Browser CJS + 内联 CSS)
├── icon.svg                  # 咕嘎插件品牌图标（用于 DSH 市场与设置栏）
├── src/
│   ├── index.ts              # Host 入口：配置 Schema、凭据监听、供应商挂载
│   ├── protocol.ts           # 前后端共享数据结构与路由契约
│   ├── host/
│   │   ├── guga-client.ts    # 咕嘎现有 API 封装 (/api/status, /pricing, /user/self, /token, /data/self, /log/self)
│   │   ├── token-pool.ts     # 按需懒加载与缓存 [DSH] <分组> 专属密钥池
│   │   ├── pricing.ts        # 定价解析、人民币换算、tags 多模态/推理/容量智能映射
│   │   ├── relay.ts          # HighSpeed 国内直连 / CF 线路切换与延迟测速
│   │   ├── adapter.ts        # DSH LLM Adapter 与上游错误重试码映射
│   │   ├── wires/            # Chat / Responses / Anthropic / Gemini 四套流式协议实现
│   │   └── routes.ts         # 挂载于 dsh-host-webserver 的 /guga/* 本地管理接口
│   └── client/
│       ├── index.ts          # 注册 settings.section 与 conversation.input.model (-1 优先级)
│       ├── GugaSection.tsx   # 设置页：连接引导、余额卡、消耗图表、调用明细表、白名单
│       ├── ModelGroupSelect.tsx # 对话栏三级选择器（模型 · 分组倍率 · 思考档位 + 线路开关）
│       └── locales.ts        # 中英双语词典
└── test/                     # Vitest 单元测试（密钥池复用、价格换算、tags 解析、SSE 流解析）
```

### 4.2 三阶段推进里程碑（纯插件侧闭环）

| 阶段 | 核心任务 | 验收标准 |
| --- | --- | --- |
| **Phase 1：插件底座与分组密钥池** | 初始化 TypeScript + `tsdown` 工程；实现 `guga-client`、`token-pool` 按需分组建/取 Key、双线路测速切换、`/api/pricing` + `tags` 解析及四套流式协议 Wire | 零后端改动直连线上 `api.gugugagaapi.xyz`，自动复用/创建 `[DSH] <分组>` 密钥跑通多分组流式对话与工具调用 |
| **Phase 2：三级选择器与消耗明细看板** | 完成底部「模型 → 分组 → 思考强度」选择器；完成设置页引导连接卡片、余额总览、日/周/月趋势图、模型/分组占比与最近调用明细列表、白名单与兑换码功能 | 在本机 `DSH Desktop Beta` 与 `dsh web` 实测界面简洁美观，花费金额与网页后台分毫不差 |
| **Phase 3：自动化打包与多渠道发布** | 编写 Vitest 单测、README 一键安装教程与 GitHub Actions 发布流水线；将仓库切为 Public，发布 `v0.1.0` 至 **GitHub Release** 与 **npm**，并对接 DSH 社区插件市场 | 用户执行一行 `dsh plugin --profile web add <包名>` 即可安装使用 |

---

## 五、开工前最后确认 2 个小细节

1. **命名偏好**：
   - npm 包名使用 `dsh-guga-plugin` 还是更简短的 `dsh-guga`？（GitHub 仓库保持 `arflerfoxmoon-png/dsh-guga-plugin`）
   - DSH 界面内展示名称用 **「咕嘎 API」** 还是 **「咕咕嘎嘎 API」**？
2. **首期范围**：按上述 **纯客户端 0 后端改动方案** 直接启动 Phase 1 开发，把可选的 `generate_image` 生图工具留到 `v0.2.0` 迭代，是否可以？
