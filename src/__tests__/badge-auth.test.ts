import { describe, expect, it } from 'vitest';
import { renderBadgeSvg } from '@/lib/badge-svg';
import {
  isSafeWebhookUrl,
  maskDestination,
  signSessionToken,
  verifySessionToken,
} from '@/lib/auth';

describe('SVG Badge renderer', () => {
  it('formats numbers and escapes XML special characters', () => {
    const svg = renderBadgeSvg({
      label: 'dsh<market>',
      value: 1642810,
      color: '#10B981',
      style: 'flat',
    });
    expect(svg).toContain('<svg');
    expect(svg).toContain('dsh&lt;market&gt;');
    expect(svg).toContain('1.64M');
    expect(svg).not.toContain('dsh<market>');
  });

  it('supports for-the-badge style', () => {
    const svg = renderBadgeSvg({
      label: 'downloads',
      value: 12400,
      style: 'for-the-badge',
    });
    expect(svg).toContain('height="28"');
    expect(svg).toContain('12.4K');
  });
});

describe('Auth & SSRF guards', () => {
  it('signs and verifies admin session cookies', () => {
    const token = signSessionToken(1700000000000);
    expect(verifySessionToken(token)).toBe(true);
    expect(verifySessionToken(`${token}tampered`)).toBe(false);
    expect(verifySessionToken(undefined)).toBe(false);
  });

  it('blocks SSRF internal/loopback webhook destinations', () => {
    expect(isSafeWebhookUrl('https://open.feishu.cn/open-apis/bot/v2/hook/abc')).toBe(true);
    expect(isSafeWebhookUrl('http://127.0.0.1:8080/hook')).toBe(false);
    expect(isSafeWebhookUrl('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(isSafeWebhookUrl('http://192.168.1.10/webhook')).toBe(false);
    expect(isSafeWebhookUrl('http://localhost:3000/api')).toBe(false);
    expect(isSafeWebhookUrl('ftp://example.com')).toBe(false);
  });

  it('masks webhook URLs and email addresses', () => {
    expect(maskDestination('https://open.feishu.cn/open-apis/bot/v2/hook/123456abcd')).toBe(
      'https://open.feishu.cn/****abcd'
    );
    expect(maskDestination('ops@example.com')).toBe('op***@example.com');
  });
});
