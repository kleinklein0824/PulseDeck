import { nanoid } from 'nanoid';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { getAdapter } from '@/collectors/registry';
import type { CollectorContext } from '@/collectors/types';
import { HttpError, fetchWithRetry } from '@/collectors/http';
import { db, ensureSchema } from '@/db';
import { growthAnnotations, projects, targets } from '@/db/schema';
import {
  type AccountDiscoveryHandles,
  getAccountDiscoveryHandles,
  getGistSyncMeta,
  saveAccountDiscoveryHandles,
  saveGistSyncMeta,
} from '@/lib/github-oauth';
import {
  type LiveMonitorConfig,
  getEffectiveGithubToken,
  getLiveMonitorConfig,
  getNetworkConfig,
  getSetting,
  normalizeLiveMonitorConfig,
  rewriteGithubApiUrl,
  saveLiveMonitorConfig,
  setSetting,
} from '@/lib/settings';

export const GIST_CONFIG_FILENAME = 'pulsedeck-config.json';
export const GIST_CONFIG_SCHEMA_VERSION = '1.0' as const;

export const GistProjectSchema = z.object({
  slug: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable().optional(),
  iconUrl: z.string().nullable().optional(),
  repoUrl: z.string().nullable().optional(),
  homepageUrl: z.string().nullable().optional(),
  isPublic: z.boolean().optional().default(true),
  sortOrder: z.number().int().optional().default(0),
});

export const GistTargetSchema = z.object({
  projectSlug: z.string().min(1),
  platform: z.enum(['npm', 'npmmirror', 'github_release', 'dsh_market', 'vscode', 'openvsx']),
  identifier: z.string().min(1),
  displayName: z.string().min(1),
  countsTowardTotal: z.boolean().optional().default(true),
  enabled: z.boolean().optional().default(true),
  externalUrl: z.string().nullable().optional(),
  iconUrl: z.string().nullable().optional(),
});

export const GistAnnotationSchema = z.object({
  projectSlug: z.string().nullable().optional(),
  eventDate: z.string().min(1),
  category: z.string().optional().default('launch'),
  title: z.string().min(1),
  url: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export const GistConfigPayloadSchema = z.object({
  schemaVersion: z.literal(GIST_CONFIG_SCHEMA_VERSION),
  appVersion: z.string().min(1),
  exportedAt: z.string().min(1),
  projects: z.array(GistProjectSchema),
  targets: z.array(GistTargetSchema),
  growthAnnotations: z.array(GistAnnotationSchema).optional().default([]),
  preferences: z
    .object({
      themePalette: z.string().nullable().optional(),
      liveMonitor: z.record(z.string(), z.unknown()).optional(),
      accountHandles: z
        .object({
          npmUsername: z.string().optional(),
          vscodePublisher: z.string().optional(),
          openvsxNamespace: z.string().optional(),
        })
        .optional(),
    })
    .optional()
    .default({}),
});

export type GistConfigPayload = z.infer<typeof GistConfigPayloadSchema>;

export interface GistPushResult {
  gistId: string;
  gistUrl: string;
  pushedAtMs: number;
  summary: string;
  counts: {
    projects: number;
    targets: number;
    growthAnnotations: number;
  };
}

export interface GistPullResult {
  gistId: string;
  gistUrl: string;
  pulledAtMs: number;
  projectsAdded: number;
  targetsAdded: number;
  annotationsAdded: number;
  settingsRestored: string[];
  summary: string;
}

export function serializeGistConfigPayload(input: {
  projects: Array<{
    slug: string;
    name: string;
    description?: string | null;
    iconUrl?: string | null;
    repoUrl?: string | null;
    homepageUrl?: string | null;
    isPublic?: boolean;
    sortOrder?: number;
  }>;
  targets: Array<{
    projectSlug: string;
    platform: 'npm' | 'npmmirror' | 'github_release' | 'dsh_market' | 'vscode' | 'openvsx';
    identifier: string;
    displayName: string;
    countsTowardTotal?: boolean;
    enabled?: boolean;
    externalUrl?: string | null;
    iconUrl?: string | null;
  }>;
  growthAnnotations?: Array<{
    projectSlug?: string | null;
    eventDate: string;
    category?: string;
    title: string;
    url?: string | null;
    notes?: string | null;
  }>;
  preferences?: {
    themePalette?: string | null;
    liveMonitor?: Partial<LiveMonitorConfig>;
    accountHandles?: Partial<AccountDiscoveryHandles>;
  };
}): GistConfigPayload {
  return GistConfigPayloadSchema.parse({
    schemaVersion: GIST_CONFIG_SCHEMA_VERSION,
    appVersion: '0.4.1',
    exportedAt: new Date().toISOString(),
    projects: input.projects.map((p) => ({
      slug: p.slug,
      name: p.name,
      description: p.description ?? null,
      iconUrl: p.iconUrl ?? null,
      repoUrl: p.repoUrl ?? null,
      homepageUrl: p.homepageUrl ?? null,
      isPublic: p.isPublic ?? true,
      sortOrder: p.sortOrder ?? 0,
    })),
    targets: input.targets.map((t) => ({
      projectSlug: t.projectSlug,
      platform: t.platform,
      identifier: t.identifier,
      displayName: t.displayName,
      countsTowardTotal: t.countsTowardTotal ?? true,
      enabled: t.enabled ?? true,
      externalUrl: t.externalUrl ?? null,
      iconUrl: t.iconUrl ?? null,
    })),
    growthAnnotations: (input.growthAnnotations ?? []).map((a) => ({
      projectSlug: a.projectSlug ?? null,
      eventDate: a.eventDate,
      category: a.category ?? 'launch',
      title: a.title,
      url: a.url ?? null,
      notes: a.notes ?? null,
    })),
    preferences: {
      themePalette: input.preferences?.themePalette ?? null,
      liveMonitor: input.preferences?.liveMonitor
        ? (input.preferences.liveMonitor as Record<string, unknown>)
        : undefined,
      accountHandles: input.preferences?.accountHandles
        ? {
            npmUsername: input.preferences.accountHandles.npmUsername ?? '',
            vscodePublisher: input.preferences.accountHandles.vscodePublisher ?? '',
            openvsxNamespace: input.preferences.accountHandles.openvsxNamespace ?? '',
          }
        : undefined,
    },
  });
}

export async function buildGistConfigPayload(): Promise<GistConfigPayload> {
  await ensureSchema();

  const [projRows, targetRows, annotationRows, themePalette, liveMonitor, accountHandles] =
    await Promise.all([
      db.select().from(projects),
      db.select().from(targets),
      db.select().from(growthAnnotations),
      getSetting('theme_palette').catch(() => null),
      getLiveMonitorConfig(),
      getAccountDiscoveryHandles(),
    ]);

  const slugById = new Map(projRows.map((p) => [p.id, p.slug]));

  const validTargets = targetRows
    .map((t) => {
      const projectSlug = slugById.get(t.projectId);
      if (!projectSlug) return null;
      return {
        projectSlug,
        platform: t.platform as GistConfigPayload['targets'][number]['platform'],
        identifier: t.identifier,
        displayName: t.displayName,
        countsTowardTotal: t.countsTowardTotal,
        enabled: t.enabled,
        externalUrl: t.externalUrl,
        iconUrl: t.iconUrl,
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const validAnnotations = annotationRows.map((a) => ({
    projectSlug: a.projectId ? slugById.get(a.projectId) ?? null : null,
    eventDate: a.eventDate,
    category: a.category,
    title: a.title,
    url: a.url,
    notes: a.notes,
  }));

  return serializeGistConfigPayload({
    projects: projRows.map((p) => ({
      slug: p.slug,
      name: p.name,
      description: p.description,
      iconUrl: p.iconUrl,
      repoUrl: p.repoUrl,
      homepageUrl: p.homepageUrl,
      isPublic: p.isPublic,
      sortOrder: p.sortOrder,
    })),
    targets: validTargets,
    growthAnnotations: validAnnotations,
    preferences: {
      themePalette,
      liveMonitor,
      accountHandles,
    },
  });
}

async function gistApiRequest<T>(
  path: string,
  token: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {}
): Promise<T> {
  const netCfg = await getNetworkConfig();
  const url = rewriteGithubApiUrl(`https://api.github.com${path}`, netCfg.githubApiBase);

  const res = await fetchWithRetry(url, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    timeoutMs: init.timeoutMs ?? 15_000,
    maxRetries: 0,
  });

  return (await res.json()) as T;
}

function mapGistScopeError(err: unknown): Error {
  if (err instanceof HttpError) {
    if (err.status === 403 || err.status === 404) {
      return new Error(
        '当前 GitHub 授权未包含 gist 权限（或目标 Gist 不可访问），请重新连接 GitHub 并勾选「私有 Gist 跨设备配置同步」。'
      );
    }
    if (err.status === 401) {
      return new Error('GitHub 登录凭据已失效，请重新连接 GitHub 账号。');
    }
  }
  return err instanceof Error ? err : new Error(String(err));
}

interface GitHubGistResponse {
  id: string;
  html_url: string;
  public: boolean;
  updated_at?: string;
  files?: Record<string, { filename?: string; content?: string }>;
}

export async function pushConfigToPrivateGist(
  ctx: CollectorContext = {}
): Promise<GistPushResult> {
  const token = ctx.githubToken ?? (await getEffectiveGithubToken());
  if (!token) {
    throw new Error('请先连接 GitHub 账号并勾选「私有 Gist 跨设备配置同步」。');
  }

  const [payload, currentMeta] = await Promise.all([
    buildGistConfigPayload(),
    getGistSyncMeta(),
  ]);

  const filesBody = {
    description: 'PulseDeck Workspace Config Sync (Private · No Secrets)',
    public: false,
    files: {
      [GIST_CONFIG_FILENAME]: {
        content: JSON.stringify(payload, null, 2),
      },
    },
  };

  let gist: GitHubGistResponse | null = null;
  if (currentMeta.gistId) {
    try {
      gist = await gistApiRequest<GitHubGistResponse>(
        `/gists/${encodeURIComponent(currentMeta.gistId)}`,
        token,
        { method: 'PATCH', body: filesBody }
      );
    } catch (err) {
      if (!(err instanceof HttpError && err.status === 404)) {
        throw mapGistScopeError(err);
      }
      // Existing Gist was deleted remotely; fall through to create a new private one
    }
  }

  if (!gist) {
    try {
      gist = await gistApiRequest<GitHubGistResponse>('/gists', token, {
        method: 'POST',
        body: filesBody,
      });
    } catch (err) {
      throw mapGistScopeError(err);
    }
  }

  const pushedAtMs = Date.now();
  const summary = `已推送 ${payload.projects.length} 个项目 · ${payload.targets.length} 个渠道 · ${payload.growthAnnotations.length} 条打点`;

  await saveGistSyncMeta({
    gistId: gist.id,
    gistUrl: gist.html_url,
    lastPushedAtMs: pushedAtMs,
    lastPulledAtMs: currentMeta.lastPulledAtMs,
    lastSummary: summary,
  });

  return {
    gistId: gist.id,
    gistUrl: gist.html_url,
    pushedAtMs,
    summary,
    counts: {
      projects: payload.projects.length,
      targets: payload.targets.length,
      growthAnnotations: payload.growthAnnotations.length,
    },
  };
}

export async function mergeGistConfigIntoDb(payload: GistConfigPayload): Promise<{
  projectsAdded: number;
  targetsAdded: number;
  annotationsAdded: number;
  settingsRestored: string[];
}> {
  await ensureSchema();

  const existingProjects = await db.select().from(projects);
  const existingBySlug = new Map(existingProjects.map((p) => [p.slug.toLowerCase(), p]));
  const existingByRepo = new Map(
    existingProjects
      .filter((p) => p.repoUrl)
      .map((p) => [p.repoUrl!.trim().toLowerCase(), p])
  );

  let projectsAdded = 0;
  let targetsAdded = 0;
  let annotationsAdded = 0;
  const settingsRestored: string[] = [];

  const slugToProjectId = new Map<string, string>();
  for (const p of existingProjects) {
    slugToProjectId.set(p.slug.toLowerCase(), p.id);
  }

  for (const gp of payload.projects) {
    const matched =
      existingBySlug.get(gp.slug.toLowerCase()) ??
      (gp.repoUrl ? existingByRepo.get(gp.repoUrl.trim().toLowerCase()) : undefined);

    if (matched) {
      slugToProjectId.set(gp.slug.toLowerCase(), matched.id);
      continue;
    }

    const id = nanoid();
    const now = new Date();
    await db.insert(projects).values({
      id,
      slug: gp.slug,
      name: gp.name,
      description: gp.description ?? null,
      iconUrl: gp.iconUrl ?? null,
      repoUrl: gp.repoUrl ?? null,
      homepageUrl: gp.homepageUrl ?? null,
      isPublic: gp.isPublic ?? true,
      sortOrder: gp.sortOrder ?? 0,
      createdAt: now,
      updatedAt: now,
    });
    slugToProjectId.set(gp.slug.toLowerCase(), id);
    projectsAdded++;
  }

  const existingTargets = await db.select().from(targets);
  const existingTargetKeys = new Set(
    existingTargets.map((t) => `${t.projectId}::${t.platform}::${t.identifier.toLowerCase()}`)
  );

  for (const gt of payload.targets) {
    const projectId = slugToProjectId.get(gt.projectSlug.toLowerCase());
    if (!projectId) continue;
    const key = `${projectId}::${gt.platform}::${gt.identifier.toLowerCase()}`;
    if (existingTargetKeys.has(key)) continue;

    const adapter = getAdapter(gt.platform);
    await db.insert(targets).values({
      id: nanoid(),
      projectId,
      platform: gt.platform,
      identifier: gt.identifier,
      displayName: gt.displayName,
      countsTowardTotal: gt.countsTowardTotal ?? adapter.defaultCountsTowardTotal,
      enabled: gt.enabled ?? true,
      externalUrl: gt.externalUrl ?? null,
      iconUrl: gt.iconUrl ?? null,
    });
    existingTargetKeys.add(key);
    targetsAdded++;
  }

  const existingAnnotations = await db.select().from(growthAnnotations);
  const existingAnnotationKeys = new Set(
    existingAnnotations.map(
      (a) => `${a.projectId ?? ''}::${a.eventDate}::${a.title.toLowerCase()}`
    )
  );

  for (const ga of payload.growthAnnotations) {
    const projectId = ga.projectSlug
      ? slugToProjectId.get(ga.projectSlug.toLowerCase()) ?? null
      : null;
    const key = `${projectId ?? ''}::${ga.eventDate}::${ga.title.toLowerCase()}`;
    if (existingAnnotationKeys.has(key)) continue;

    await db.insert(growthAnnotations).values({
      id: nanoid(),
      projectId,
      eventDate: ga.eventDate,
      category: ga.category ?? 'launch',
      title: ga.title,
      url: ga.url ?? null,
      notes: ga.notes ?? null,
    });
    existingAnnotationKeys.add(key);
    annotationsAdded++;
  }

  if (payload.preferences?.themePalette) {
    await setSetting('theme_palette', payload.preferences.themePalette);
    settingsRestored.push('主题配色');
  }

  if (payload.preferences?.liveMonitor) {
    const normalized = normalizeLiveMonitorConfig(
      payload.preferences.liveMonitor as Partial<LiveMonitorConfig>
    );
    await saveLiveMonitorConfig(normalized);
    settingsRestored.push('实时监控偏好');
  }

  if (payload.preferences?.accountHandles) {
    await saveAccountDiscoveryHandles(payload.preferences.accountHandles);
    settingsRestored.push('公开作者句柄');
  }

  return {
    projectsAdded,
    targetsAdded,
    annotationsAdded,
    settingsRestored,
  };
}

export async function pullConfigFromPrivateGist(
  opts: { gistId?: string } = {},
  ctx: CollectorContext = {}
): Promise<GistPullResult> {
  const token = ctx.githubToken ?? (await getEffectiveGithubToken());
  if (!token) {
    throw new Error('请先连接 GitHub 账号并勾选「私有 Gist 跨设备配置同步」。');
  }

  const currentMeta = await getGistSyncMeta();
  let resolvedGistId = opts.gistId?.trim() || currentMeta.gistId || '';

  if (!resolvedGistId) {
    let gistList: GitHubGistResponse[] = [];
    try {
      gistList = await gistApiRequest<GitHubGistResponse[]>('/gists?per_page=30', token);
    } catch (err) {
      throw mapGistScopeError(err);
    }
    const matching =
      gistList.find((g) => !g.public && g.files && GIST_CONFIG_FILENAME in g.files) ??
      gistList.find((g) => g.files && GIST_CONFIG_FILENAME in g.files);

    if (!matching) {
      throw new Error(
        `未在当前 GitHub 账号下找到包含 ${GIST_CONFIG_FILENAME} 的同步 Gist，请先在原设备执行一次「推送配置到私有 Gist」或手动输入 Gist ID。`
      );
    }
    resolvedGistId = matching.id;
  }

  let gist: GitHubGistResponse;
  try {
    gist = await gistApiRequest<GitHubGistResponse>(
      `/gists/${encodeURIComponent(resolvedGistId)}`,
      token
    );
  } catch (err) {
    throw mapGistScopeError(err);
  }

  const rawContent = gist.files?.[GIST_CONFIG_FILENAME]?.content;
  if (!rawContent) {
    throw new Error(`目标 Gist (${resolvedGistId}) 中未包含 ${GIST_CONFIG_FILENAME} 文件。`);
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawContent);
  } catch {
    throw new Error(`${GIST_CONFIG_FILENAME} JSON 格式无效`);
  }

  const payload = GistConfigPayloadSchema.parse(parsedJson);
  const mergeRes = await mergeGistConfigIntoDb(payload);

  const pulledAtMs = Date.now();
  const summary = `新增 ${mergeRes.projectsAdded} 个项目、${mergeRes.targetsAdded} 个渠道、${mergeRes.annotationsAdded} 条打点`;

  await saveGistSyncMeta({
    gistId: gist.id,
    gistUrl: gist.html_url,
    lastPushedAtMs: currentMeta.lastPushedAtMs,
    lastPulledAtMs: pulledAtMs,
    lastSummary: summary,
  });

  // Ensure imported projects remain discoverable by setting updatedAt if needed (no-op touch)
  void eq;

  return {
    gistId: gist.id,
    gistUrl: gist.html_url,
    pulledAtMs,
    ...mergeRes,
    summary,
  };
}
