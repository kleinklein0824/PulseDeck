import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEVELOPER_CREDITS, MIT_LICENSE_TEXT } from '@/lib/developer-credits';

describe('immutable developer credits & open-source IP files', () => {
  it('freezes DEVELOPER_CREDITS at runtime so logged-in users or scripts cannot mutate it', () => {
    expect(Object.isFrozen(DEVELOPER_CREDITS)).toBe(true);
    expect(() => {
      (DEVELOPER_CREDITS as unknown as { authorName: string }).authorName = 'OtherAuthor';
    }).toThrow(TypeError);

    expect(DEVELOPER_CREDITS.authorName).toBe('Kleinwu');
    expect(DEVELOPER_CREDITS.githubLogin).toBe('kleinklein0824');
    expect(DEVELOPER_CREDITS.githubUrl).toBe('https://github.com/kleinklein0824');
    expect(DEVELOPER_CREDITS.gmail).toBe('kleinkleinwu@gmail.com');
    expect(DEVELOPER_CREDITS.qqEmail).toBe('2571543714@qq.com');
    expect(DEVELOPER_CREDITS.licenseId).toBe('MIT');
    expect(MIT_LICENSE_TEXT).toContain('MIT License');
    expect(MIT_LICENSE_TEXT).toContain('Kleinwu');
  });

  it('ships LICENSE and NOTICE files with Kleinwu copyright & MIT notice', () => {
    const root = process.cwd();
    const licenseText = fs.readFileSync(path.join(root, 'LICENSE'), 'utf8');
    const noticeText = fs.readFileSync(path.join(root, 'NOTICE'), 'utf8');

    expect(licenseText).toContain('MIT License');
    expect(licenseText).toContain('Kleinwu');
    expect(licenseText).toContain('kleinklein0824');

    expect(noticeText).toContain('MIT License');
    expect(noticeText).toContain('Kleinwu');
    expect(noticeText).toContain('kleinkleinwu@gmail.com');
    expect(noticeText).toContain('2571543714@qq.com');
  });
});
