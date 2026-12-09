import { describe, expect, it } from 'vitest';
import {
  cleanEmailCode,
  emailSignInErrorMessage,
  isPlausibleEmail,
  normalizeSignInEmail,
  parseSignInApp,
  resendSecondsLeft,
} from './emailSignIn';

describe('e-mail sign-in rules', () => {
  it('normalises the address: trimmed and lower-cased, nothing else', () => {
    expect(normalizeSignInEmail('  Mei.Lin+zh@Example.COM \n')).toBe('mei.lin+zh@example.com');
    expect(normalizeSignInEmail(42)).toBe('');
  });

  it('accepts plausible addresses only', () => {
    for (const ok of ['a@b.co', 'mei.lin+zh@example.com', 'x@mail.qq.com', 'ming@163.com']) expect(isPlausibleEmail(ok), ok).toBe(true);
    for (const bad of ['', 'nobody', '@example.com', 'a@', 'a@b', 'a@@b.com', 'a b@example.com', 'a@example..com', 'claude@system.local', 'x@host.test', 'x@a.invalid', 'x@b.example', 'x@c.localhost', 'a@.example.com', '"a"@example.com', 'a@example.com\r\nBcc: x@y.z', `${'a'.repeat(65)}@example.com`, `a@${'b'.repeat(250)}.com`]) {
      expect(isPlausibleEmail(bad), JSON.stringify(bad)).toBe(false);
    }
  });

  it('a code is exactly 6 digits (spaces and dashes typed between them are fine)', () => {
    expect(cleanEmailCode('123456')).toBe('123456');
    expect(cleanEmailCode(' 123 456 ')).toBe('123456');
    expect(cleanEmailCode('123-456')).toBe('123456');
    for (const bad of ['12345', '1234567', 'abcdef', '12345a', '', null, 123456]) expect(cleanEmailCode(bad)).toBeNull();
  });

  it('app: absent = zh; zh and es; nothing else', () => {
    expect(parseSignInApp(undefined)).toBe('zh');
    expect(parseSignInApp('zh')).toBe('zh');
    expect(parseSignInApp('es')).toBe('es');
    expect(parseSignInApp('xx')).toBeNull();
  });

  it('resend countdown', () => {
    expect(resendSecondsLeft(null, 5)).toBe(0);
    expect(resendSecondsLeft(0, 0)).toBe(60);
    expect(resendSecondsLeft(0, 59_001)).toBe(1);
    expect(resendSecondsLeft(0, 60_000)).toBe(0);
  });

  it('every refusal reads as a sentence', () => {
    for (const r of ['invalid_request', 'invalid_code', 'invite_only', 'rate_limited', 'network', 'unavailable', undefined]) {
      expect(emailSignInErrorMessage(r).length).toBeGreaterThan(10);
    }
  });
});
