# 咕嘎 DSH 插件

在 DSH Web 的「设置 → 咕嘎 API」连接账号，打开咕嘎网页登录，核对设备确认码并允许接入。授权完成后，在 DSH 的模型选择器里选择「咕嘎 API」下的模型和分组。断开连接会请求咕嘎撤销该授权令牌。

## 本地安装

使用 Node.js 24.9 以上和 DSH Web 0.2.2-rc.5。

```powershell
pnpm install --frozen-lockfile
pnpm run build
npm pack
dsh plugin --profile web add (Resolve-Path ./dsh-guga-plugin-0.1.0.tgz).Path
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
