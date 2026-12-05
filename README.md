# 咕嘎 DSH 插件

在对话输入框打开模型选择器，依次选择「咕嘎 API → 分组 → 模型」。同名模型在不同分组是独立路由。搜索框也可直接按模型名、分组名或倍率查找。

连接后，AI 可以调用 `guga_catalog` 查看当前账号可用的分组、模型、价格和调用条件。固定费率按站端目录计算，动态价格和 Auto 路由会列出计费规则或候选分组。

在对话里指定咕嘎生图模型和分组即可。AI 会查询该路由支持的尺寸、宽高比和提示词参数，通过 `guga_generate_image` 提交一张图，再用 `guga_image_status` 取回结果。生图沿用已绑定账号的余额。每个任务回执带有用量记录链接，收到站点响应后还会显示站点请求 ID。任务状态保留在本次 DSH 运行中，重启后可在站内核账。

在咕嘎「使用日志 → 通用日志」按令牌名称 `DSH-Guga` 查看插件调用，或按回执里的请求 ID 定位单笔。等待超时或图片未送达时，先看状态和扣费记录，再决定是否重新生成。

要让 AI 用另一个分组的模型作为子代理，在「插件 → 官方 → 子代理」启用模型选择，勾选允许委派的咕嘎模型，然后新建会话。主会话可以用 0.8x 分组，同时请 AI 用获准的 0.08x 分组模型处理一项子任务。委派沿用 DSH 原生的会话授权。

在 DSH Web 的「设置 → 咕嘎 API」连接账号，打开咕嘎网页登录，核对设备确认码并允许接入。授权完成后，在 DSH 的模型选择器里选择「咕嘎 API」下的模型和分组。断开连接会请求咕嘎撤销该授权令牌。

## 本地安装

使用 Node.js 24.9 以上和 DSH Web 0.2.2-rc.5。

```powershell
pnpm install --frozen-lockfile
pnpm run build
npm pack
dsh plugin --profile web add (Resolve-Path ./dsh-guga-plugin-0.2.1.tgz).Path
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
