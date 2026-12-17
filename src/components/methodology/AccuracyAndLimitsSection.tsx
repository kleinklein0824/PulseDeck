'use client';

import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Layers,
  ShieldCheck,
  Sigma,
} from 'lucide-react';

const FORMULAS = [
  {
    title: '1. 防重复计数总盘聚合',
    badge: 'countsTowardTotal',
    formula: 'Total = npm + npmmirror + github_release + vscode(installs) + openvsx',
    detail:
      'dsh_market 目录 30d 数字已包含 npm 与 npmmirror 汇总，系统强制设置 countsTowardTotal=false，仅提取全站排名、dsh.so 审计标签及与本地 30d 数值做偏差核验。',
  },
  {
    title: '2. npm 零值断崖自动消除',
    badge: 'utcDaysAgo(1)',
    formula: 'fetchRange = [createdDate, utcDaysAgo(1)] · 清除 today=0 占位行',
    detail:
      'npm 与 npmmirror 按 UTC 日历归档，当天未结束前常返回 0。同步引擎只回溯至昨日已完成 UTC 日，并清除当日 0 值占位记录，确保最新完整日 KPI 与 7 日均线不被假零拉低。',
  },
  {
    title: '3. 14 日阻尼线性趋势预测',
    badge: 'computeForecast',
    formula: 'slope = clamp(rawSlope × 0.65, ±8% × meanY) · band = 0.65·σ·√(step/7)',
    detail:
      '取最近 28 天日增量做最小二乘线性回归，对斜率施加 0.65 阻尼并限幅在均值 ±8%/日以内，从近 7 日均值平滑外推未来 14 天趋势与置信区间。',
  },
  {
    title: '4. 发版与推广事件 ROI 归因',
    badge: 'Before/After 7d',
    formula: 'liftPct = (after7dAvg − before7dAvg) / before7dAvg × 100%',
    detail:
      '对比版本发布或运营标注日期前 7 天（[-7d, -1d]）与后 7 天（[0d, +6d]）日均下载量，量化每次发版或文章传播的真实净增量。',
  },
  {
    title: '5. 多项目 GitHub Star 去重与采样',
    badge: 'Stargazers 采样',
    formula: 'Stars = Σ unique(repoSlug) · prefer github_api > dsh_catalog',
    detail:
      '当同一仓库同时关联 npm 包与插件市场时按 repoSlug 去重；历史点不足 3 个时在 GitHub REST 400 页上限内均匀抽取最多 10 页 starred_at 时间戳还原真实 Star 成长曲线。',
  },
  {
    title: '6. 数据健康分 (0–100) 扣分模型',
    badge: 'reconcile.ts',
    formula: 'Score = 100 − 8×errorTargets − 2×negDays − 10×npmDrift(>10%) − 4×catalogStar',
    detail:
      '实时核验本地 30 日 npm 合计与官方 point/last-month 的漂移率（≤5% 记 verified），并统计异常同步与负增量天数综合给出可信度评分。',
  },
];

const ACCURACY_LIMITS = [
  {
    level: '说明',
    title: 'npm 官方下载包含 CI/CD 与镜像同步请求',
    desc: '这是 npmjs.org 上游统计口径本身的特征（非本地采集误差），建议结合 VS Code 纯安装数与 GitHub Stars 交叉评估真实终端用户规模。',
  },
  {
    level: '注意',
    title: '快照类平台存在“离线日均摊”近似',
    desc: 'GitHub Releases、VS Code、Open VSX 不提供按日历史 API；若连续多日未开机或未运行云端同步，漏抓期间的新增只能按天均摊并标记 isInterpolated=true。',
  },
  {
    level: '边界',
    title: 'UTC 00:00 对齐与北京时间存在 8 小时时差',
    desc: '为严格匹配 npm / GitHub 官方统计窗口，所有每日指标按 UTC 日期落库（北京时间每日 08:00 跨日）。',
  },
  {
    level: '上限',
    title: '超大型仓库（>40,000 Stars）历史采样上限',
    desc: 'GitHub REST Stargazers 分页接口最多允许访问前 400 页（40,000 条记录），超过 4 万星的早期记录只能通过当前总星数锚点与持续每日快照追踪。',
  },
  {
    level: '核验',
    title: '如何确认当前面板数据是否精准可靠？',
    desc: '可前往「设置体检」点击「执行实时对账核验」，直接对比本地 30 日 npm 汇总与官方 api.npmjs.org/downloads/point/last-month 及 dsh-market 目录 30d 数值，偏差 ≤5% 即表示数据高度一致。',
  },
];

export function AccuracyAndLimitsSection() {
  return (
    <div className="space-y-4">
      {/* Anti-double-counting flow diagram */}
      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-brand-text" />
            <span>防重复计数汇总架构</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            清晰区分“独立增量渠道”与“聚合目录源”，确保多平台挂载同一项目时总下载量绝不翻倍。
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-md border border-brand-border bg-brand-soft/60 p-3 space-y-1.5">
            <div className="font-semibold text-brand-text flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5" />
              <span>独立增量渠道（计入总盘）</span>
            </div>
            <ul className="space-y-1 text-[11px] text-[var(--fg-muted)] font-mono">
              <li>• npm 官方按日下载</li>
              <li>• npmmirror 国内镜像日下载</li>
              <li>• GitHub Releases 附件总下载</li>
              <li>• VS Code 纯安装量 (install)</li>
              <li>• Open VSX 扩展安装量</li>
            </ul>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-500" />
              <span>聚合目录源（仅对账隔离）</span>
            </div>
            <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
              <code className="font-mono text-[var(--fg)]">dsh-market</code> 目录中披露的 30d 数值本身由{' '}
              <code className="font-mono">npm + npmmirror</code> 聚合而来，因此默认{' '}
              <code className="font-mono">countsTowardTotal = false</code>，仅保留排名、审计状态与 30d 偏差核验。
            </p>
          </div>

          <div className="rounded-md border border-[var(--border)] bg-[var(--bg)]/60 p-3 space-y-1.5">
            <div className="font-semibold flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
              <span>实时脉冲与昨日完整日分离</span>
            </div>
            <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">
              日内轮询的增量变化写入 <code className="font-mono">live_events</code> 与今日盘中缓存，主 KPI 明确标注「最新完整日增量」与「今日实时」各自口径，互不混淆。
            </p>
          </div>
        </div>
      </section>

      {/* Core calculation formulas */}
      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <Sigma className="h-4 w-4 text-brand-text" />
            <span>核心指标计算公式与去噪规则</span>
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {FORMULAS.map((f) => (
            <div
              key={f.title}
              className="rounded-md border border-[var(--border)] bg-[var(--bg)]/50 p-3 space-y-1.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{f.title}</span>
                <span className="px-1.5 py-0.5 rounded font-mono text-[10px] border border-[var(--border)] bg-[var(--surface)] text-[var(--fg-muted)]">
                  {f.badge}
                </span>
              </div>
              <div className="p-1.5 rounded bg-[var(--surface)] border border-[var(--border)] font-mono text-[10px] text-brand-text break-all">
                {f.formula}
              </div>
              <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">{f.detail}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Honest reliability & known limits */}
      <section className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-500" />
            <span>精准度评估与已知统计边界（透明披露）</span>
          </h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            不夸大算法能力，如实说明每类数据源的误差来源与最佳实践建议。
          </p>
        </div>

        <div className="divide-y divide-[var(--border)]">
          {ACCURACY_LIMITS.map((item) => (
            <div key={item.title} className="py-2.5 flex items-start gap-2.5 text-xs">
              <span className="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--bg)] font-mono text-[10px] text-[var(--fg-muted)] shrink-0 mt-0.5">
                {item.level}
              </span>
              <div className="space-y-0.5">
                <div className="font-medium">{item.title}</div>
                <p className="text-[11px] text-[var(--fg-muted)] leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
