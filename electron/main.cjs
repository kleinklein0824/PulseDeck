const { app, BrowserWindow, Menu, Notification, Tray, dialog, ipcMain, nativeImage, screen, session, shell } = require('electron');
const { spawn, execSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

if (process.platform === 'win32') {
  app.setAppUserModelId('com.pulsedeck.monitor.v04');
}

let mainWindow = null;
let popupWindow = null;
let popupReadyPromise = null;
let popupHideTimer = null;
let popupRemainingMs = 0;
let popupTimerStartedAt = 0;
let popupHovering = false;

let tray = null;
let serverProcess = null;
let serverUrl = '';
let isQuitting = false;
let isMiniMode = false;
let normalBounds = { width: 1380, height: 880 };

let livePollTimer = null;
let nextPollAtMs = null;
let lastPollAtMs = null;
let isPolling = false;
let isPaused = false;
let lastSummary = null;
let liveConfig = {
  enabled: true,
  pollIntervalMinutes: 5,
  startupAutoSync: true,
  startupPopup: true,
  notifyOnDownloadRise: true,
  minDownloadDelta: 1,
  notifyOnStarRise: true,
  notifyOnMilestone: true,
  notifyOnNewVersion: true,
  popupChannel: 'both',
  popupDurationSec: 10,
  soundEnabled: false,
  quietHoursEnabled: false,
  quietHoursStart: 23,
  quietHoursEnd: 8,
};

const internalCronSecret = crypto.randomBytes(24).toString('hex');

function getDataDir() {
  const dir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getStandaloneDir() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'standalone');
  }
  return path.resolve(__dirname, '..', 'desktop-stage', 'standalone');
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 3456;
      srv.close(() => resolve(port));
    });
  });
}

function killServerTree() {
  if (!serverProcess) return;
  const pid = serverProcess.pid;
  try {
    if (process.platform === 'win32' && pid) {
      execSync(`taskkill /PID ${pid} /T /F`, { stdio: 'ignore' });
    } else {
      serverProcess.kill('SIGTERM');
    }
  } catch {
    try {
      serverProcess.kill();
    } catch {
      // ignore
    }
  }
  serverProcess = null;
}

async function waitForHealth(baseUrl, timeoutMs = 25_000, shouldAbort = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (shouldAbort && shouldAbort()) {
      return null;
    }
    try {
      const res = await fetch(`${baseUrl}/api/health`, {
        signal: AbortSignal.timeout(1500),
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // server still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

function formatShort(n) {
  if (typeof n !== 'number' || Number.isNaN(n)) return '—';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(Math.round(n));
}

function updateTrayTooltipFromSummary(summary) {
  if (!tray || !summary) return;
  const todayVal =
    typeof summary.todayDownloads === 'number' && summary.todayDownloads > 0
      ? summary.todayDownloads
      : summary.latestCompletedDayDownloads ?? summary.latestDayDownloads ?? 0;
  tray.setToolTip(
    `PulseDeck · 累计 ${formatShort(summary.totalCumulative)} · 今日 +${formatShort(todayVal)} · ★ ${formatShort(summary.totalStars)}`
  );
}

async function refreshTrayTooltip() {
  if (!tray || !serverUrl) return;
  try {
    const res = await fetch(`${serverUrl}/api/health`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return;
    const data = await res.json();
    if (data.summary) {
      lastSummary = data.summary;
      updateTrayTooltipFromSummary(data.summary);
    }
  } catch {
    // ignore
  }
}

function showDesktopNotice(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body });
  n.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  n.show();
}

function toggleAlwaysOnTopState() {
  if (!mainWindow) return false;
  const next = !mainWindow.isAlwaysOnTop();
  mainWindow.setAlwaysOnTop(next);
  return next;
}

function toggleMiniModeState() {
  if (!mainWindow) return false;
  isMiniMode = !isMiniMode;
  if (isMiniMode) {
    normalBounds = mainWindow.getBounds();
    const { workArea } = screen.getDisplayMatching(normalBounds);
    const w = 460;
    const h = 680;
    mainWindow.setMinimumSize(360, 480);
    mainWindow.setBounds({
      x: Math.max(workArea.x, workArea.x + workArea.width - w - 20),
      y: Math.max(workArea.y, workArea.y + workArea.height - h - 20),
      width: w,
      height: h,
    });
    mainWindow.setAlwaysOnTop(true);
  } else {
    mainWindow.setMinimumSize(960, 640);
    mainWindow.setAlwaysOnTop(false);
    mainWindow.setBounds(normalBounds);
  }
  return isMiniMode;
}

function clearPopupTimer() {
  if (popupHideTimer) {
    clearTimeout(popupHideTimer);
    popupHideTimer = null;
  }
}

function hideFloatingPopup() {
  clearPopupTimer();
  popupHovering = false;
  if (popupWindow && !popupWindow.isDestroyed()) {
    popupWindow.hide();
  }
}

function schedulePopupAutoDismiss(ms) {
  clearPopupTimer();
  popupRemainingMs = Math.max(1500, ms);
  if (popupHovering) return;
  popupTimerStartedAt = Date.now();
  popupHideTimer = setTimeout(() => {
    hideFloatingPopup();
  }, popupRemainingMs);
}

function ensurePopupWindow() {
  if (popupWindow && !popupWindow.isDestroyed()) {
    return popupReadyPromise || Promise.resolve(popupWindow);
  }

  popupWindow = new BrowserWindow({
    width: 392,
    height: 230,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    focusable: false,
    show: false,
    hasShadow: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'popup-preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  popupWindow.on('closed', () => {
    popupWindow = null;
    popupReadyPromise = null;
    clearPopupTimer();
  });

  popupReadyPromise = new Promise((resolve) => {
    popupWindow.webContents.once('did-finish-load', () => {
      resolve(popupWindow);
    });
  });

  void popupWindow.loadFile(path.join(__dirname, 'popup.html'));
  return popupReadyPromise;
}

async function showFloatingPopup(payload) {
  if (!payload || isQuitting) return false;
  try {
    const win = await ensurePopupWindow();
    if (!win || win.isDestroyed()) return false;

    const highlightsCount = Array.isArray(payload.highlights)
      ? Math.min(3, payload.highlights.length)
      : 0;
    const width = 392;
    const height = Math.min(320, Math.max(216, 214 + (highlightsCount > 0 ? 12 + highlightsCount * 28 : 0)));

    const { workArea } = screen.getPrimaryDisplay();
    const x = Math.max(workArea.x + 8, workArea.x + workArea.width - width - 16);
    const y = Math.max(workArea.y + 8, workArea.y + workArea.height - height - 16);

    win.setBounds({ x, y, width, height });
    win.setAlwaysOnTop(true, 'screen-saver');
    popupHovering = false;
    win.webContents.send('popup-data', payload);
    win.showInactive();
    schedulePopupAutoDismiss((Number(payload.durationSec) || 10) * 1000);
    return true;
  } catch {
    return false;
  }
}

function getLiveMonitorStateSnapshot() {
  return {
    isPolling,
    isPaused,
    nextPollAtMs,
    lastPollAtMs,
    config: liveConfig,
    summary: lastSummary,
  };
}

function showAboutDeveloperDialog() {
  const detail = [
    '版本：PulseDeck v0.4.0',
    '开发者：Kleinwu',
    'GitHub：https://github.com/kleinklein0824 (@kleinklein0824)',
    'Gmail：kleinkleinwu@gmail.com',
    'QQ 邮箱：2571543714@qq.com',
    '开源协议：MIT License',
    '版权声明：Copyright © 2026 Kleinwu (@kleinklein0824)',
    '',
    '本程序由开发者 Kleinwu 原创开发并依 MIT 协议开源发布，二次分发须保留原作者版权及许可声明。',
  ].join('\n');

  const opts = {
    type: 'info',
    title: '关于 PulseDeck · 开发者与开源知识产权',
    message: 'PulseDeck — 插件与 npm 下载量监控面板',
    detail,
    buttons: ['打开作者 GitHub', '关闭'],
    defaultId: 1,
    cancelId: 1,
  };

  const p = mainWindow && !mainWindow.isDestroyed()
    ? dialog.showMessageBox(mainWindow, opts)
    : dialog.showMessageBox(opts);

  return p.then((res) => {
    if (res.response === 0) {
      void shell.openExternal('https://github.com/kleinklein0824');
    }
  });
}

function rebuildTrayMenu() {
  if (!tray) return;
  const dataDir = getDataDir();
  const statusLabel = isPolling
    ? '状态：正在刷新数据...'
    : isPaused || !liveConfig.enabled
      ? '状态：实时轮询已暂停'
      : `状态：实时监控中 · 每 ${liveConfig.pollIntervalMinutes} 分钟`;

  const menu = Menu.buildFromTemplate([
    { label: statusLabel, enabled: false },
    { type: 'separator' },
    {
      label: '显示 PulseDeck',
      click: () => {
        if (mainWindow) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    {
      label: '立即刷新并播报数据',
      enabled: !isPolling,
      click: () => void runLivePoll('manual', { forceAll: true, forcePopup: true }),
    },
    {
      label: isPaused ? '恢复实时轮询' : '暂停实时轮询',
      click: () => toggleLivePauseState(),
    },
    {
      label: '预览桌面战报弹窗',
      click: () => void previewTestPopup(),
    },
    { type: 'separator' },
    {
      label: '切换迷你挂件模式',
      click: () => toggleMiniModeState(),
    },
    {
      label: '切换窗口置顶',
      click: () => toggleAlwaysOnTopState(),
    },
    {
      label: '在浏览器中打开',
      click: () => void shell.openExternal(serverUrl),
    },
    {
      label: '打开本地数据目录',
      click: () => void shell.openPath(dataDir),
    },
    { type: 'separator' },
    {
      label: '关于 PulseDeck · 作者与开源协议',
      click: () => void showAboutDeveloperDialog(),
    },
    {
      label: '退出 PulseDeck',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function clearLivePollTimer() {
  if (livePollTimer) {
    clearTimeout(livePollTimer);
    livePollTimer = null;
  }
}

function scheduleNextPoll() {
  clearLivePollTimer();
  if (!serverUrl || isQuitting || isPaused || !liveConfig.enabled) {
    nextPollAtMs = null;
    rebuildTrayMenu();
    return;
  }
  const intervalMins = Math.max(1, Math.min(60, Number(liveConfig.pollIntervalMinutes) || 5));
  const delayMs = intervalMins * 60 * 1000;
  nextPollAtMs = Date.now() + delayMs;
  livePollTimer = setTimeout(() => {
    void runLivePoll('poll');
  }, delayMs);
  rebuildTrayMenu();
}

function toggleLivePauseState(explicitPaused) {
  if (typeof explicitPaused === 'boolean') {
    isPaused = explicitPaused;
  } else {
    isPaused = !isPaused;
  }
  scheduleNextPoll();
  return getLiveMonitorStateSnapshot();
}

function dispatchPopupNotification(popup) {
  if (!popup) return;
  const channel = liveConfig.popupChannel || 'both';
  if (channel === 'desktop_card' || channel === 'both') {
    void showFloatingPopup(popup);
  } else if (channel === 'system_toast') {
    showDesktopNotice(
      popup.title,
      `${popup.subtitle} · 累计 ${formatShort(popup.totalCumulative)} · 今日 +${formatShort(popup.todayDownloads)}`
    );
  }
}

async function previewTestPopup() {
  if (!serverUrl) return false;
  try {
    const res = await fetch(`${serverUrl}/api/live/test-popup`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${internalCronSecret}`,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return false;
    const data = await res.json();
    if (data.config) {
      liveConfig = { ...liveConfig, ...data.config };
    }
    if (data.popup) {
      if (liveConfig.popupChannel === 'system_toast') {
        showDesktopNotice(data.popup.title, data.popup.subtitle);
      } else {
        await showFloatingPopup(data.popup);
      }
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

async function runLivePoll(reason = 'poll', extraOptions = {}) {
  if (!serverUrl || isPolling) return null;
  isPolling = true;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setProgressBar(2);
  }
  rebuildTrayMenu();

  let eventPayload = null;
  try {
    const res = await fetch(`${serverUrl}/api/live/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${internalCronSecret}`,
      },
      body: JSON.stringify({
        reason,
        forceAll: Boolean(extraOptions.forceAll),
        forcePopup: Boolean(extraOptions.forcePopup),
        projectId: extraOptions.projectId || undefined,
      }),
      signal: AbortSignal.timeout(120_000),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const data = await res.json();
    if (data.config) {
      liveConfig = { ...liveConfig, ...data.config };
    }
    if (data.snapshot) {
      lastSummary = {
        totalCumulative: data.snapshot.totalCumulative,
        todayDownloads: data.snapshot.todayDownloads,
        latestCompletedDayDownloads: data.snapshot.latestCompletedDayDownloads,
        latestCompletedDayDate: data.snapshot.latestCompletedDayDate,
        totalStars: data.snapshot.totalStars,
        lastSyncedAt: data.snapshot.lastSyncedAt,
        targetCount: data.snapshot.targetCount,
      };
      updateTrayTooltipFromSummary(lastSummary);
    } else if (data.summary) {
      lastSummary = data.summary;
      updateTrayTooltipFromSummary(lastSummary);
    }

    lastPollAtMs = Date.now();
    scheduleNextPoll();

    eventPayload = {
      reason,
      skipped: Boolean(data.skipped),
      sync: data.sync ?? null,
      snapshot: data.snapshot ?? null,
      shouldNotify: Boolean(data.shouldNotify),
      popup: data.popup ?? null,
      config: liveConfig,
      summary: lastSummary,
      nextPollAtMs,
      isPaused,
      error: null,
    };

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('live-sync-result', eventPayload);
    }

    if (data.shouldNotify && data.popup) {
      dispatchPopupNotification(data.popup);
    }

    if (data.sync && data.sync.alertsTriggered > 0) {
      showDesktopNotice(
        'PulseDeck 监控里程碑 / 告警触发',
        `本次同步完成（${data.sync.succeeded}/${data.sync.totalTargets} 成功），触发了 ${data.sync.alertsTriggered} 条告警规则。`
      );
    }
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err);
    scheduleNextPoll();
    eventPayload = {
      reason,
      skipped: false,
      sync: null,
      snapshot: null,
      shouldNotify: false,
      popup: null,
      config: liveConfig,
      summary: lastSummary,
      nextPollAtMs,
      isPaused,
      error: errMsg,
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('live-sync-result', eventPayload);
    }
  } finally {
    isPolling = false;
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(-1);
    }
    rebuildTrayMenu();
  }

  return eventPayload;
}

function createSplashHtml() {
  const splashLogo = `<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72" viewBox="0 0 256 256" fill="none" style="display:block;margin:0 auto 14px;filter:drop-shadow(0 8px 24px rgba(16,185,129,0.22));">
    <defs>
      <linearGradient id="spBg" x1="12" y1="12" x2="244" y2="244" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#151D26"/>
        <stop offset="100%" stop-color="#080B10"/>
      </linearGradient>
      <linearGradient id="spRim" x1="12" y1="12" x2="244" y2="244" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#4B6175"/>
        <stop offset="100%" stop-color="#1E293B"/>
      </linearGradient>
      <linearGradient id="spStroke" x1="44" y1="120" x2="174" y2="120" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#10B981"/>
        <stop offset="52%" stop-color="#2DD4BF"/>
        <stop offset="100%" stop-color="#38BDF8"/>
      </linearGradient>
      <radialGradient id="spStar" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(198 56) scale(22)">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="42%" stop-color="#FEF9C3"/>
        <stop offset="100%" stop-color="#F59E0B"/>
      </radialGradient>
    </defs>
    <rect x="12" y="12" width="232" height="232" rx="54" fill="url(#spBg)"/>
    <path d="M44 132 L72 132 L94 92 L128 160 L174 76 L174 185 L44 185 Z" fill="#10B981" fill-opacity="0.12"/>
    <rect x="54" y="194" width="148" height="17" rx="8.5" fill="url(#spStroke)"/>
    <path d="M44 132 L72 132 L94 92 L128 160 L174 76" stroke="url(#spStroke)" stroke-width="21" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M198 34 Q198 56 220 56 Q198 56 198 78 Q198 56 176 56 Q198 56 198 34 Z" fill="url(#spStar)"/>
    <rect x="13.2" y="13.2" width="229.6" height="229.6" rx="52.8" stroke="url(#spRim)" stroke-width="2.4"/>
  </svg>`;
  const html = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>PulseDeck</title></head>
<body style="margin:0;background:#09090b;color:#fafafa;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;">
  <div style="text-align:center;">
    ${splashLogo}
    <div style="font-size:20px;font-weight:600;letter-spacing:-0.02em;margin-bottom:8px;">PulseDeck</div>
    <div style="font-size:12px;color:#a1a1aa;">正在启动本地监控引擎与实时脉冲服务...</div>
    <div style="font-size:11px;color:#71717a;margin-top:18px;">Developed by Kleinwu (@kleinklein0824) · MIT License</div>
  </div>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function isLocalAppUrl(targetUrl) {
  try {
    const u = new URL(targetUrl);
    return (
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost') &&
      serverUrl &&
      u.port === new URL(serverUrl).port
    );
  } catch {
    return false;
  }
}

function parseElectronProxyString(raw) {
  if (!raw || typeof raw !== 'string') return '';
  for (const part of raw.split(';')) {
    const token = part.trim();
    if (!token || token.toUpperCase() === 'DIRECT') continue;
    const upper = token.toUpperCase();
    if (upper.startsWith('PROXY ')) {
      const hostPort = token.slice(6).trim();
      if (hostPort) return `http://${hostPort}`;
    } else if (upper.startsWith('HTTPS ')) {
      const hostPort = token.slice(6).trim();
      if (hostPort) return `https://${hostPort}`;
    } else if (upper.startsWith('HTTP ')) {
      const hostPort = token.slice(5).trim();
      if (hostPort) return `http://${hostPort}`;
    }
  }
  return '';
}

async function detectSystemProxy() {
  try {
    const raw = await session.defaultSession.resolveProxy('https://api.github.com');
    return parseElectronProxyString(raw);
  } catch {
    return '';
  }
}

async function bootDesktop() {
  const dataDir = getDataDir();
  const dbPath = path.join(dataDir, 'monitor.db');
  const standaloneDir = getStandaloneDir();
  const serverEntry = path.join(standaloneDir, 'server.js');
  const iconPath = path.join(__dirname, 'icon.png');
  const appIcon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined;

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#09090b',
    title: 'PulseDeck — 插件与 npm 下载量监控中心',
    icon: appIcon,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  await mainWindow.loadURL(createSplashHtml());

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isLocalAppUrl(url) && /^https?:/i.test(url)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith('data:') && !isLocalAppUrl(url) && /^https?:/i.test(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  if (!fs.existsSync(serverEntry)) {
    const errHtml = `data:text/html;charset=utf-8,${encodeURIComponent(
      `<body style="background:#09090b;color:#ef4444;font-family:monospace;padding:32px;">Missing standalone server at: ${serverEntry}</body>`
    )}`;
    await mainWindow.loadURL(errHtml);
    return;
  }

  const port = await findFreePort();
  serverUrl = `http://127.0.0.1:${port}`;
  const detectedSystemProxy = await detectSystemProxy();

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: standaloneDir,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: String(port),
      PULSEDECK_DESKTOP: '1',
      PULSEDECK_DATA_DIR: dataDir,
      PULSEDECK_SYSTEM_PROXY: detectedSystemProxy,
      DATABASE_URL: `file:${dbPath}`,
      PUBLIC_DASHBOARD: 'true',
      CRON_SECRET: internalCronSecret,
    },
  });

  let stderrHead = '';
  let stderrTail = '';
  let serverExited = false;
  let serverExitCode = null;

  serverProcess.stderr?.on('data', (chunk) => {
    const text = chunk.toString();
    if (stderrHead.length < 2500) {
      stderrHead = (stderrHead + text).slice(0, 2500);
    }
    stderrTail = (stderrTail + text).slice(-1500);
  });

  serverProcess.on('exit', (code) => {
    serverExited = true;
    serverExitCode = code;
  });

  const healthInfo = await waitForHealth(serverUrl, 25_000, () => serverExited);
  if (!healthInfo) {
    const combinedLog =
      stderrHead && stderrTail && stderrHead !== stderrTail
        ? `${stderrHead}\n...\n${stderrTail}`
        : stderrHead || stderrTail || '(no stderr output)';
    const escapedLog = combinedLog
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    const titleMsg = serverExited
      ? `PulseDeck 后台服务启动失败 (exit code: ${serverExitCode})`
      : 'PulseDeck 后台服务启动超时';
    const errHtml = `data:text/html;charset=utf-8,${encodeURIComponent(
      `<body style="background:#09090b;color:#fafafa;font-family:monospace;padding:32px;">
        <h2 style="color:#ef4444;">${titleMsg}</h2>
        <pre style="white-space:pre-wrap;color:#a1a1aa;">${escapedLog}</pre>
      </body>`
    )}`;
    await mainWindow.loadURL(errHtml);
    return;
  }

  if (healthInfo.liveMonitor && typeof healthInfo.liveMonitor === 'object') {
    liveConfig = { ...liveConfig, ...healthInfo.liveMonitor };
  }
  if (healthInfo.summary) {
    lastSummary = healthInfo.summary;
  }

  await mainWindow.loadURL(serverUrl);

  if (appIcon) {
    tray = new Tray(appIcon);
    tray.setToolTip('PulseDeck 下载量监控中心');
    tray.on('double-click', () => {
      if (mainWindow) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    if (lastSummary) {
      updateTrayTooltipFromSummary(lastSummary);
    }
    rebuildTrayMenu();
  }

  // Trigger startup auto-sync & summary popup shortly after initial paint
  if (liveConfig.startupAutoSync !== false) {
    setTimeout(() => void runLivePoll('startup', { forceAll: true }), 1500);
  } else {
    scheduleNextPoll();
  }
}

ipcMain.on('popup-dismiss', () => {
  hideFloatingPopup();
});

ipcMain.on('popup-hover', (_event, hovering) => {
  popupHovering = Boolean(hovering);
  if (popupHovering) {
    if (popupHideTimer) {
      clearTimeout(popupHideTimer);
      popupHideTimer = null;
      const elapsed = Date.now() - popupTimerStartedAt;
      popupRemainingMs = Math.max(1500, popupRemainingMs - elapsed);
    }
  } else if (popupWindow && !popupWindow.isDestroyed() && popupWindow.isVisible()) {
    schedulePopupAutoDismiss(popupRemainingMs || 4000);
  }
});

ipcMain.on('popup-open-app', (_event, targetRoute) => {
  hideFloatingPopup();
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (typeof targetRoute === 'string' && targetRoute.startsWith('/') && targetRoute !== '/') {
      mainWindow.webContents.send('navigate-route', targetRoute);
    }
  }
});

ipcMain.handle('open-data-dir', async () => {
  await shell.openPath(getDataDir());
  return true;
});

ipcMain.handle('open-external', async (_event, url) => {
  if (typeof url === 'string' && /^https?:/i.test(url)) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

ipcMain.handle('toggle-always-on-top', () => toggleAlwaysOnTopState());
ipcMain.handle('toggle-mini-mode', () => toggleMiniModeState());
ipcMain.handle('get-window-state', () => ({
  alwaysOnTop: Boolean(mainWindow?.isAlwaysOnTop()),
  miniMode: isMiniMode,
}));
ipcMain.handle('send-notification', (_event, title, body) => {
  if (typeof title === 'string' && typeof body === 'string') {
    showDesktopNotice(title, body);
    return true;
  }
  return false;
});

ipcMain.handle('get-live-monitor-state', () => getLiveMonitorStateSnapshot());

ipcMain.handle('trigger-live-poll', async (_event, opts = {}) => {
  const reason = opts.reason === 'startup' || opts.reason === 'manual' ? opts.reason : 'poll';
  return await runLivePoll(reason, opts);
});

ipcMain.handle('toggle-live-pause', (_event, explicitPaused) => {
  return toggleLivePauseState(explicitPaused);
});

ipcMain.handle('notify-live-config-changed', (_event, cfg) => {
  if (cfg && typeof cfg === 'object') {
    liveConfig = { ...liveConfig, ...cfg };
  }
  scheduleNextPoll();
  return getLiveMonitorStateSnapshot();
});

ipcMain.handle('show-desktop-popup', async (_event, payload) => {
  if (!payload || typeof payload !== 'object') return false;
  if (liveConfig.popupChannel === 'system_toast') {
    showDesktopNotice(payload.title || 'PulseDeck 实时战报', payload.subtitle || '');
    return true;
  }
  return await showFloatingPopup(payload);
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  clearLivePollTimer();
  clearPopupTimer();
  if (popupWindow && !popupWindow.isDestroyed()) {
    popupWindow.destroy();
    popupWindow = null;
  }
  killServerTree();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !tray) {
    isQuitting = true;
    app.quit();
  }
});

app.whenReady().then(() => void bootDesktop());
