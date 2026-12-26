# 咕嘎 DSH 插件

在对话输入框打开模型选择器，依次选择「咕嘎 API → 系列 → 模型 → 分组」。同名模型在不同分组是独立路由。搜索框也可直接按模型名、分组名或倍率查找。

**0.3.13** 修复了部分旧版 DSH 无法读取设置、刷新后模型目录仍为空的问题。设置页将自动更新开关与版本检查分开显示。套餐按标准张、次数或金额显示剩余量，并标注已过期或已停用的套餐。

**0.3.11**：分组拒绝访问时刷新模型目录，保留账号授权，不自动重发或切换计费分组。请重新选择可用分组。

**0.3.9**：适配 DSH `0.3.0-rc.2` 的模型目录、图片附件和工具注册接口。首次使用请点「刷新目录」。展开、搜索、重开和切换模型都只读当前账号的内存目录。临时网络错误保留上次成功结果，请稍后重试。启用 Subscription Hub 的用户仍用原生选择器，可在「设置 → 咕嘎 API」点「刷新模型目录」。推理和工具仍可按需读取路由。

连接后，AI 可以调用 `guga_catalog` 查看当前账号可用的分组、模型、价格和调用条件。固定费率按站端目录计算，动态价格和 Auto 路由会列出计费规则或候选分组。

在对话里指定咕嘎生图模型和分组即可。GPT Image、Gemini Image 和 NovelAI 会按各自的协议提交。AI 会先查该路由支持的尺寸、宽高比和提示词参数，再用 `guga_generate_image` 提交一张图，用 `guga_image_status` 取回会话附件。DSH 压缩预览时会同时提供原图文件。生图沿用已绑定账号的余额。

每个任务回执带有用量记录链接，收到站点响应后还会显示站点请求 ID。任务状态保留在本次 DSH 运行中，重启后可在站内核账。

要使用参考图，在 DSH 消息中上传图片，再指定模型和修改要求。AI 可以通过 `guga_image_references` 查找当前会话已上传的图片。参考图仅在明确指定后随生图请求提交，支持 PNG、JPEG 和 WebP。

| 咕嘎模型 | 文生图接口 | 参考图接口 |
| --- | --- | --- |
| GPT Image 2、2.5、2.6 | `/v1/images/generations` | `/v1/images/edits`，路由上限见模型目录 |
| Gemini 3 Pro Image、3.1 Flash Image | 兼容线路用 `/v1/chat/completions`，原生线路用 `generateContent` | 对应线路使用同一接口，路由上限见模型目录 |
| NovelAI 4.5、5 | `/v1/chat/completions` 的绘图请求 | `/v1/images/edits`，以模型目录的路由限制为准 |

`guga_catalog` 按分组列出插件实际使用的生图和编辑接口，以及可用分辨率和参数。兼容线路的上游可能自行决定输出画布。

在咕嘎「使用日志 → 通用日志」按令牌名称 `DSH-Guga` 查看插件调用，或按回执里的请求 ID 定位单笔。等待超时或图片未送达时，先看状态和扣费记录，再决定是否重新生成。

要让 AI 用另一个分组的模型作为子代理，在「插件 → 官方 → 子代理」启用模型选择，勾选允许委派的咕嘎模型，然后新建会话。主会话可以用 0.8x 分组，同时请 AI 用获准的 0.08x 分组模型处理一项子任务。委派沿用 DSH 原生的会话授权。

## 自动更新

在「设置 → 咕嘎 API」打开「自动更新」后，插件会立即检查并安装 GitHub 正式版，以后在 DSH 启动 30 秒后和每 12 小时检查一次。默认关闭，也可选择「检查更新」后手动安装。如果旧版设置页无法打开，或当前 DSH 没有提供插件管理服务，请使用下方发布包安装。

只下载本仓库对应版本的安装包，校验 GitHub 返回的 SHA-256 后交给 DSH 插件管理器安装。若提示重启，保存工作后重启 DSH。不会自动重启或降级。旧版用户需要先手动安装一次带有此功能的版本。

## 安装与连接

适用于 DSH Desktop Beta 和 DSH Web。桌面版以内置 DSH 核心版本为准。已用本地模拟账号在 DSH Web 核心 `0.2.0-rc.2`、`0.2.1-rc.5`、`0.2.2-rc.5`、`0.3.0-rc.2` 和 `0.3.0-rc.5` 上验证安装、授权、目录刷新与分组选模。运行 Web 版时，请使用符合该 DSH 版本要求的 Node.js，插件自身最低要求为 24.9。

1. 在 DSH Desktop 的插件管理器打开安装插件，将下面的发布包地址粘贴到安装输入框。
2. 安装完成后重启 DSH。在「设置 → 咕嘎 API」点连接，登录咕嘎网页，核对验证码后授权。
3. 点「刷新模型目录」，再在模型选择器中选「咕嘎 API → 系列 → 模型 → 分组」。断开连接时，插件会请求咕嘎撤销该授权令牌。

发布包地址

```text
https://github.com/arflerfoxmoon-png/dsh-guga-plugin/releases/download/v0.3.13/dsh-guga-plugin-0.3.13.tgz
```

DSH Web 用户可以在终端安装同一发布包。

```powershell
dsh plugin --profile web add https://github.com/arflerfoxmoon-png/dsh-guga-plugin/releases/download/v0.3.13/dsh-guga-plugin-0.3.13.tgz
dsh web
```

## 从源码构建


```powershell
pnpm install --frozen-lockfile
pnpm run build
npm pack
dsh plugin --profile web add (Resolve-Path ./dsh-guga-plugin-0.3.13.tgz).Path
dsh web
```

默认连接 `https://api.gugugagaapi.xyz`。站点需要启用 `/api/dsh/device/*`、`/dsh/device` 和 `/api/dsh/v1/models`，并支持 `X-Guga-Group` 分组选路。

联调其他环境时，在隔离 DSH profile 的 patch 中为 `ui-guga-provider` 设置 `config.baseURL`。插件按站点地址区分保存的授权，回环地址可用 HTTP 进行本机联调。

```yaml
- id: ui-guga-provider
  config:
    baseURL: http://127.0.0.1:18761
```

`pnpm run typecheck` 和 `pnpm run test` 可检查插件类型、设备轮询和分组流式调用。
