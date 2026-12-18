<div align="center">

<img src="./docs/media/pulsedeck-banner.png" alt="PulseDeck v0.4.0 OpenMotion 宣传片封面" width="100%" />

# PulseDeck v0.4.1

**面向开源作者与独立开发者的全渠道下载量 & Star 实时监控台**

[![Version](https://img.shields.io/badge/version-v0.4.1-10B981?style=flat-square)](https://github.com/kleinklein0824/PulseDeck/releases/tag/v0.4.1)
[![License: MIT](https://img.shields.io/badge/License-MIT-0A84FF?style=flat-square)](./LICENSE)
[![Platform](https://img.shields.io/badge/Windows-.exe%20Installer%20%26%20Portable-5856D6?style=flat-square)](https://github.com/kleinklein0824/PulseDeck/releases/tag/v0.4.1)
[![Stack](https://img.shields.io/badge/Next.js%2016-Electron%20%2B%20SQLite-18181B?style=flat-square)](#%E6%8A%80%E6%9C%AF%E6%9E%B6%E6%9E%84)

统一聚合 **GitHub Releases / Stars、npm、npmmirror（国内镜像）、dsh-market、VS Code Marketplace 与 Open VSX** 数据趋势、项目自动排名、发版拉动归因与桌面原生实时脉冲提示。

**原创开发者：Kleinwu ([`@kleinklein0824`](https://github.com/kleinklein0824))** · MIT 开源协议 · 100% 本地零后端隐私优先

</div>

---

## 🎬 产品宣传片与实机动态预览

<div align="center">
  <img src="./docs/media/pulsedeck-preview.gif" alt="PulseDeck v0.4.0 OpenMotion 实机动态预览（25.7 秒节选）" width="92%" />
</div>

> 🎥 **[观看完整 1080p 宣传片（2 分 33.6 秒）](https://github.com/kleinklein0824/PulseDeck/releases/download/v0.4.0/PulseDeck-v0.4.0-Promo-OpenMotion-1080p30.mp4)**
>
> **OpenMotion 重制版** · 1920×1080 / 30 fps · 21 个场景、18 条本机 `PulseDeck.exe` 实机录屏，含原创版式、动态图形与配乐。也已作为 `PulseDeck-v0.4.0-Promo-OpenMotion-1080p30.mp4` 随 [GitHub Release v0.4.0](https://github.com/kleinklein0824/PulseDeck/releases/tag/v0.4.0) 发布。
>
> 制作方式、镜头时间表与验收边界见 [宣传片与验收说明](./docs/promo.md)。成片 SHA-256：`01d1b7bc02781ad20b8b84905354b90554b3da8c2a7daa39ecbfc5199bca94d5`。

---

## ✨ v0.4.1 新增亮点：真实度审计与 GitHub Traffic 独立人数归档

在不改动现有总览大盘数字、实时脉冲与桌面端核心体验的前提下，新增独立页面 **「真实度审计」(`/authenticity`)**，专治开源下载数据中的“npm 爬虫底噪”与“作者自测干扰”：

- **🛡️ 渠道纯净度分层与去噪估算引擎**
  - 自动区分高信噪比渠道（`npmmirror`、`GitHub Releases`、`VS Code`、`Open VSX`）与高底噪渠道（`npm`）。
  - 基于非发版/非运营标注静默期分位数剥离 npm 常态爬虫底噪（带热门包上限保护，避免误伤大流量项目）；在发版窗口检测孤立爬虫尖峰并削峰，同时完整保留多渠道共振带来的真实增长。
  - 提供 **严格挤水分 / 均衡推荐 / 宽松去噪** 三档预设、**下载水分拆解瀑布图**与 **A–D 四维真实度评分**。
- **✂️ 作者维护与自测扣减器**
  - 支持按项目配置「每次发版默认自测扣减次数（npmmirror / GitHub Releases / npm）」及按日期手动登记临时调试/CI 扣减记录，重算净下载量。
- **👥 GitHub Traffic 官方去重独立人数永久归档（Uniques）**
  - 支持在 GitHub Device Flow 中勾选最小权限 `public_repo`（或 `repo`），按需拉取自己仓库的 `Views Uniques`、`Clones Uniques` 与 `Top Referrers`，突破 GitHub 官方仅保留 14 天的限制，永久沉淀至本地 SQLite。
- **📝 简历 / README 客观口径生成器**
  - 自动结合原始分发量、高信噪比净量、估算实在区间与 GitHub Traffic 独立人数，生成 **README 展示版 / 求职简历严谨版 / 面试追问拆解要点**，一键复制不踩坑。

---

## ✨ v0.4.0 核心亮点

- **🔑 GitHub Device Flow 免密授权与配额接管**
  - 采用路线 A 零中心后端轻量架构：无需部署登录服务器，也无需在开源代码里内置敏感 `Client Secret`。
  - 默认仅申请最小只读权限 `read:user`（可选按需勾选 `repo` 私有仓库或 `gist` 跨设备同步），授权后立即将 GitHub API 配额从 `60/h` 提升至 `5,000/h`。
- **🛰️ 多渠道联合账号资产自动嗅探**
  - 登录后通过 GitHub GraphQL 批量读取名下所有仓库的 Stars、Releases 与 `package.json`，并免登录联合检索 **npm (`maintainer:{username}`)、npmmirror、VS Code Marketplace、Open VSX 与 dsh-market**。
  - 自动按项目与 Monorepo 子包分组聚合，对比本地已有监控目标，一键批量新建或追加渠道并回溯历史数据。
- **🏆 项目与仓库自动排行榜（Auto Leaderboard）**
  - 新增可视化排行榜板块，支持按 **综合影响力 / 累计下载 / GitHub Stars / 近 7 日热度 / 增速黑马 / 渠道覆盖** 6 大维度实时排名（含前 3 领奖台徽章、健康分 S/A/B/C 评级、趋势火花线与对象分类筛选排序）。
- **🎨 全域美学主题调色盘**
  - 参考 Apple HIG 与 Google Material 3 色阶，内置 **8 套灵感预设主题** + 实时 HSV/HEX 取色器 + **极简中性 / 沉浸融合 / 氛围浓彩** 3 级背景融合度，联动整页画布底色、顶栏毛玻璃、环境光晕与图表语义色。
- **☁️ 私有 GitHub Gist 跨设备配置同步**
  - 支持将监控项目清单、运营事件打点、主题配色、桌面实时监控策略推送到用户个人名下的私有 GitHub Gist，严格剥离 Token、Webhook 等敏感凭据，并在新设备一键无损合并恢复。
- **📊 防重复计数、增长实验室与 Windows 桌面原生端**
  - 严防 `dsh_market` 与 `npm` 重复累加；提供 365 天 GitHub 风格热度日历、六维健康雷达、发版归因沙盘与一键周报；Windows 桌面端支持系统托盘悬停读数、置顶挂件与实时涨跌桌面弹窗。
- **🛡️ 完整开源知识产权声明与内置署名面板**
  - 软件界面底部与「设置体检」页均内置只读 **Developer Credits & MIT 开源知识产权声明板块**，完整保留原作者版权信息与联系方式。

---

## 🔑 接入你自己的 GitHub 账号（6 步开启一键嗅探）

为了保护你的账号与源码安全，PulseDeck **不在源码中硬编码任何私有秘钥**。只需 1 分钟创建你自己的公开 GitHub OAuth App Client ID 即可启用 Device Flow：

1. 打开 [https://github.com/settings/applications/new](https://github.com/settings/applications/new)
2. 填写应用信息：
   - **Application name**：`PulseDeck`（可自定义）
   - **Homepage URL**：`http://localhost:3000`
   - **Authorization callback URL**：`http://localhost:3000/settings`
3. 点击 **Register application** 创建。
4. 在应用详情页找到并勾选 **Enable Device Flow** *(建议同时取消勾选 `Expire user access tokens`，避免每 8 小时重新授权)*，点击 **Update application** 保存。
5. 复制页面顶部的公开 **Client ID**（不需要生成 Client Secret）。
6. 启动 `PulseDeck`（直接运行 Release `.exe` 或源码运行 `pnpm dev`），点击顶栏「**连接 GitHub**」或在「**设置体检**」中粘贴该 Client ID 并保存，即可一键授权并自动扫描导入你的所有 GitHub / npm / 插件渠道项目。

> 💡 **关于 npm 下载量**：查询 npm 与 npmmirror 公共包下载量与作者包清单均采用官方公开无密钥接口，**无需额外登录 npm 账号**，连接 GitHub 后会自动联动识别包名与维护者名下的所有 npm 包。

---

## 🚀 快速开始

### 方式一：Windows 一键安装包 / 绿色便携版（推荐）

无需安装 Node.js、pnpm 或 Docker，前往 [Releases v0.4.1](https://github.com/kleinklein0824/PulseDeck/releases/tag/v0.4.1) 下载：

- `PulseDeck-Setup-0.4.1-github-auth.exe`：**标准 Windows 安装向导**（支持自定义安装路径、创建桌面快捷方式，覆盖升级自动保留数据）。
- `PulseDeck-Portable-0.4.1-github-auth.exe`：**单文件绿色便携版**（免安装双击即用）。

本地 SQLite 数据持久化保存在 `%APPDATA%\pulsedeck-download-monitor\data\monitor.db`，可在软件右上角点击「数据目录」按钮一键直达。

### 方式二：源码本地运行（开发者模式）

环境要求：Node.js 20+ 与 `pnpm`。

```bash
# 1. 克隆仓库
git clone https://github.com/kleinklein0824/PulseDeck.git
cd PulseDeck

# 2. 安装依赖
pnpm install

# 3. 初始化本地 SQLite 数据库（如需示例数据可执行 pnpm db:seed）
pnpm db:init

# 4. 启动开发服务器
pnpm dev
```

访问 `http://localhost:3000`。点击顶栏「连接 GitHub」按上述 6 步接入即可；如需管理解锁，可在本地新建 `.env.local`（参考 `.env.example`）配置 `ADMIN_TOKEN`（默认开发口令 `pulsedeck-dev-admin`）。

### 方式三：自行打包 Windows `.exe`

```powershell
# 一键生成图标、构建 Next.js Standalone 引擎、拷贝原生依赖并打包安装包
pnpm desktop:build
```

产物输出在 `release/` 目录（`Setup`、`Portable` 与 `win-unpacked\PulseDeck.exe`）。

### 方式四：云端零成本自部署（Vercel + Turso + GitHub Actions）

1. 在 [Turso](https://turso.tech/) 创建免费云端 libSQL 数据库，获取 `DATABASE_URL` (`libsql://...`) 与 `DATABASE_AUTH_TOKEN`。
2. 在 Vercel 导入本仓库，配置环境变量：`DATABASE_URL`、`DATABASE_AUTH_TOKEN`、`ADMIN_TOKEN`、`CRON_SECRET`、`PUBLIC_DASHBOARD="true"`，以及可选 `GITHUB_OAUTH_CLIENT_ID` / `GITHUB_TOKEN`。
3. 在仓库 `Settings → Secrets and variables → Actions` 配置相同数据库 Secrets，即可通过内置 `.github/workflows/daily-sync.yml` 每日 `UTC 01:30` 自动执行全量抓取。

---

## 🧱 技术架构

- **前端 & 服务端引擎**：Next.js 16 (App Router + Standalone) · React 19 · Tailwind CSS v4 · ECharts 6
- **本地存储 & 同步**：SQLite / libSQL (`@libsql/client`) · Drizzle ORM · GitHub Device Flow & Gist Sync
- **桌面壳封装**：Electron 45 · 系统托盘 & Windows 原生 Toast 通知 · electron-builder (NSIS / Portable)
- **测试保障**：Vitest 单元测试覆盖计费去重、历史增量引擎、排行榜聚合、GitHub 扫描与 Gist 同步脱敏

---

## 👨‍💻 开发者信息与开源知识产权声明

本软件由独立开发者 **Kleinwu** 原创设计与开发。

| 信息项 | 详情 |
| --- | --- |
| **开发者 / Author** | **Kleinwu** |
| **GitHub 主页** | [`@kleinklein0824`](https://github.com/kleinklein0824) |
| **Gmail 联系邮箱** | `kleinkleinwu@gmail.com` |
| **QQ 联系邮箱** | `2571543714@qq.com` |
| **开源许可协议** | **MIT License** |
| **版权声明** | `Copyright © 2026 Kleinwu (@kleinklein0824)` |

本项目依据 [MIT License](./LICENSE) 开源发布，完整署名与版权通告详见 [NOTICE](./NOTICE)。欢迎自由使用、学习与二次开发；在分发或衍生作品中，请依法保留原作者 **Kleinwu (`@kleinklein0824`)** 的原始版权与许可声明。

---

<div align="center">
如果 PulseDeck 帮你省下了每天翻找各平台后台的时间，欢迎给仓库点一个 ⭐ Star！
</div>
