import { isSafeWebhookUrl } from '@/lib/auth';

export type AlertChannel = 'feishu' | 'dingtalk' | 'discord' | 'webhook' | 'email';

export interface AlertPayload {
  ruleName: string;
  ruleType: string;
  title: string;
  message: string;
  value?: number;
  triggeredAt: string;
}

export interface SendResult {
  ok: boolean;
  statusCode?: number;
  error?: string;
}

function buildChannelBody(channel: string, payload: AlertPayload): Record<string, unknown> {
  const fullText = `[PulseDeck] ${payload.title}\n${payload.message}\nRule: ${payload.ruleName} (${payload.ruleType})\nTime: ${payload.triggeredAt}`;

  switch (channel) {
    case 'feishu':
      return {
        msg_type: 'text',
        content: { text: fullText },
      };
    case 'dingtalk':
      return {
        msgtype: 'markdown',
        markdown: {
          title: payload.title,
          text: `### ${payload.title}\n\n${payload.message}\n\n- **Rule**: ${payload.ruleName}\n- **Time**: ${payload.triggeredAt}`,
        },
      };
    case 'discord':
      return {
        embeds: [
          {
            title: payload.title,
            description: payload.message,
            color: payload.ruleType === 'drop' || payload.ruleType === 'sync_failure' ? 0xef4444 : 0x10b981,
            footer: { text: `PulseDeck · ${payload.ruleName}` },
            timestamp: payload.triggeredAt,
          },
        ],
      };
    default:
      return payload as unknown as Record<string, unknown>;
  }
}

export async function sendAlertNotification(
  channel: string,
  destination: string,
  payload: AlertPayload
): Promise<SendResult> {
  if (channel === 'email') {
    const webhookRelay = process.env.EMAIL_WEBHOOK_URL;
    if (!webhookRelay) {
      return {
        ok: false,
        error: 'EMAIL_WEBHOOK_URL is not configured for email relay delivery.',
      };
    }
    if (!isSafeWebhookUrl(webhookRelay)) {
      return { ok: false, error: 'Unsafe EMAIL_WEBHOOK_URL blocked.' };
    }
    const res = await fetch(webhookRelay, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: destination, ...payload }),
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok
      ? { ok: true, statusCode: res.status }
      : { ok: false, statusCode: res.status, error: `HTTP ${res.status}` };
  }

  if (!isSafeWebhookUrl(destination)) {
    return {
      ok: false,
      error: 'Webhook URL rejected by SSRF safety check (must be public http/https).',
    };
  }

  try {
    const body = buildChannelBody(channel, payload);
    const res = await fetch(destination, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      return {
        ok: false,
        statusCode: res.status,
        error: `HTTP ${res.status}: ${txt.slice(0, 150)}`,
      };
    }
    return { ok: true, statusCode: res.status };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
