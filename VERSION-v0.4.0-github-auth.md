# PulseDeck v0.4.0 (`PulseDeck-v0.4.0-github-auth`)

## 版本隔离说明

- **独立目录**：`PulseDeck-v0.4.0-github-auth/` 为独立隔离版本，与根目录 v0.3.0 完全隔离（包含独立的 `package.json`、`node_modules`、`data/monitor.db`、`electron-builder.yml`）。
- **包与产物标识**：
  - `version`: `0.4.0`
  - `appId`: `com.pulsedeck.monitor.v04`
  - 安装包输出命名：`PulseDeck-Setup-0.4.0-github-auth.exe` / `PulseDeck-Portable-0.4.0-github-auth.exe`

## v0.4.0 新增能力

1. **GitHub Device Flow 登录与配额接管**
   - 无需公网回调域名、无需在开源代码中内置 `client_secret`。
   - 默认仅申请最小只读权限 `read:user`，可选按需勾选 `repo`（私有仓库）与 `gist`（跨设备同步）。
   - 授权后自动接管 GitHub API 配额（60/h -> 5,000/h），同时兼容原有手动 PAT 与 `GITHUB_TOKEN`。
2. **多源联合账号资产自动扫描与批量导入**
   - 通过 GitHub GraphQL 批量读取名下仓库的 Stars、Releases 与根目录 `package.json`。
   - 免登录联查 npm `maintainer:{username}`、npmmirror、VS Code Marketplace、Open VSX 与本地 `dsh-market` 索引。
   - 自动聚合项目与 Monorepo 子包、对比本地已监控目标，支持分组筛选、批量新建/追加渠道与逐项历史回溯。
3. **私有 GitHub Gist 跨设备配置同步（Phase 2）**
   - 支持将项目/目标清单、运营事件打点、主题配色、实时监控策略及公开作者名推送至用户私有 Gist，并在新设备上非破坏性合并恢复。
   - 严格排除 Token、Webhook URL 等敏感凭据与庞大日指标明细。
4. **新发布资产增量感知**
   - 记录上次扫描的资产指纹，自动计算并提示新发现的发布包与渠道数量。

## 如何手动创建 GitHub OAuth App（启用 Device Flow）

1. 打开 [https://github.com/settings/applications/new](https://github.com/settings/applications/new)
2. 填写表单：
   - **Application name**：`PulseDeck`（或自定义名称）
   - **Homepage URL**：`http://localhost:3000`
   - **Authorization callback URL**：`http://localhost:3000/settings`
3. 点击 **Register application** 创建应用。
4. 进入应用详情页后，找到并勾选 **Enable Device Flow**，然后点击 **Update application** 保存。
5. 复制页面顶部的 **Client ID**（无需生成或填写 Client Secret）。
6. 在 PulseDeck 的「设置体检 -> GitHub 账号连接」或 `.env.local` 的 `GITHUB_OAUTH_CLIENT_ID` 中填入该 Client ID，即可使用「连接 GitHub」一键授权。
