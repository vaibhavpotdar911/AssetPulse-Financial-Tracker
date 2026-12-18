import { describe, it, expect, afterEach } from 'vitest';
import {
  createPasswordResetToken,
  verifyPasswordResetToken,
  computePasswordFingerprint,
  verifyPasswordFingerprint,
  maskEmail,
  resolveAppBaseUrl,
} from '@/lib/password-reset';
import { createSessionToken, verifySessionToken } from '@/lib/auth';
import { encryptSecret } from '@/lib/crypto';
import {
  generatePasswordResetEmailHtml,
  resolveSystemEmailConfig,
  buildEmailConfigFromUserSettings,
} from '@/lib/email';

describe('Unit Test: Password Reset Flow & Security Contracts', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it('creates and verifies a valid password reset token bound to the current password hash', async () => {
    const hash = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
    const token = await createPasswordResetToken({
      userId: 'user-123',
      email: 'Vaibhav@Example.com',
      passwordHash: hash,
    });

    const verified = await verifyPasswordResetToken(token);
    expect(verified).not.toBeNull();
    expect(verified?.userId).toBe('user-123');
    expect(verified?.email).toBe('vaibhav@example.com');
    expect(verifyPasswordFingerprint(hash, verified!.pwdFp)).toBe(true);
  });

  it('invalidates the reset token as soon as the password hash changes (single-use)', async () => {
    const oldHash = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';
    const newHash = '$2a$10$abcdefghijklmnopqrstuvABCDEFGHIJKLMNOPQRSTUVWXYZ01234';

    const token = await createPasswordResetToken({
      userId: 'user-123',
      email: 'user@example.com',
      passwordHash: oldHash,
    });

    const verified = await verifyPasswordResetToken(token);
    expect(verified).not.toBeNull();
    expect(verifyPasswordFingerprint(oldHash, verified!.pwdFp)).toBe(true);
    expect(verifyPasswordFingerprint(newHash, verified!.pwdFp)).toBe(false);
    expect(computePasswordFingerprint(oldHash)).not.toBe(
      computePasswordFingerprint(newHash)
    );
  });

  it('enforces strict domain separation between session JWTs and password reset tokens', async () => {
    const sessionToken = await createSessionToken({
      id: 'user-123',
      email: 'user@example.com',
      name: 'User',
    });

    const resetToken = await createPasswordResetToken({
      userId: 'user-123',
      email: 'user@example.com',
      passwordHash: null,
    });

    // Session JWT must never verify as a password reset token and vice versa
    expect(await verifyPasswordResetToken(sessionToken)).toBeNull();
    expect(await verifySessionToken(resetToken)).toBeNull();
  });

  it('rejects tampered or malformed reset tokens', async () => {
    const token = await createPasswordResetToken({
      userId: 'user-123',
      email: 'user@example.com',
      passwordHash: 'hash',
    });
    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.invalid_signature`;
    expect(await verifyPasswordResetToken(tampered)).toBeNull();
    expect(await verifyPasswordResetToken('')).toBeNull();
    expect(await verifyPasswordResetToken('not-a-jwt')).toBeNull();
  });

  it('masks email addresses safely for UI display', () => {
    expect(maskEmail('vaibhav@example.com')).toBe('v*****v@example.com');
    expect(maskEmail('ab@example.com')).toBe('a***@example.com');
    expect(maskEmail('a@example.com')).toBe('a***@example.com');
  });

  it('resolves public app URL safely, preferring APP_URL and rejecting invalid host headers', () => {
    process.env.APP_URL = 'https://fintrack.example.com/';
    const reqWithSpoofedHost = new Request('http://localhost:3000/api/auth/forgot-password', {
      headers: { host: 'evil.attacker.com', 'x-forwarded-proto': 'https' },
    });
    expect(resolveAppBaseUrl(reqWithSpoofedHost)).toBe('https://fintrack.example.com');

    delete process.env.APP_URL;
    delete process.env.NEXT_PUBLIC_APP_URL;

    const proxiedReq = new Request('http://10.42.0.10:3000/api/auth/forgot-password', {
      headers: {
        'x-forwarded-host': 'fintrack.example.com',
        'x-forwarded-proto': 'https',
      },
    });
    expect(resolveAppBaseUrl(proxiedReq)).toBe('https://fintrack.example.com');

    const invalidHostReq = new Request('http://localhost:3000/api/auth/forgot-password', {
      headers: { host: 'evil.com/path?x=1' },
    });
    expect(resolveAppBaseUrl(invalidHostReq)).toBe('http://localhost:3000');
  });

  it('generates safe HTML and plain-text password reset email content', () => {
    const resetUrl = 'https://fintrack.example.com/reset-password?token=abc.def.ghi';
    const { subject, html, text } = generatePasswordResetEmailHtml({
      to: 'user@example.com',
      recipientName: 'Vaibhav <Tester>',
      resetUrl,
      expiresInMinutes: 30,
    });

    expect(subject).toBe('[AssetPulse] Reset your password');
    expect(html).toContain('Vaibhav &lt;Tester&gt;');
    expect(html).not.toContain('<Tester>');
    expect(html).toContain(resetUrl);
    expect(html).toContain('30 minutes');
    expect(text).toContain(resetUrl);
    expect(text).toContain('30 minutes');
  });

  it('resolves system SMTP / Resend configuration and decrypts user_settings fallback', () => {
    delete process.env.RESEND_API_KEY;
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASSWORD;
    delete process.env.SMTP_FROM;
    delete process.env.EMAIL_FROM;

    expect(resolveSystemEmailConfig()).toBeNull();

    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_PORT = '587';
    process.env.SMTP_USER = 'mailer@example.com';
    process.env.SMTP_PASSWORD = 'secret-password';
    process.env.SMTP_FROM = 'AssetPulse <noreply@example.com>';

    const sysConfig = resolveSystemEmailConfig();
    expect(sysConfig).toEqual({
      provider: 'custom_smtp',
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      user: 'mailer@example.com',
      password: 'secret-password',
      from: 'AssetPulse <noreply@example.com>',
    });

    const userConfig = buildEmailConfigFromUserSettings({
      emailProvider: 'custom_smtp',
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: 'user@gmail.com',
      smtpPassword: encryptSecret('gmail-app-password'),
      smtpFrom: 'user@gmail.com',
    });
    expect(userConfig?.password).toBe('gmail-app-password');
    expect(userConfig?.host).toBe('smtp.gmail.com');
  });
});
