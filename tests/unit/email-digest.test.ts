import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  generateMaturityDigestEmailHtml,
  generateMaturityEmailHtml,
} from '@/lib/email';
import { shouldUseSecureCookie } from '@/lib/auth';

describe('Unit Test: Consolidated Maturity Email Digest & Adaptive Template', () => {
  it('generates a clean single-deposit alert when 1 FD is triggered', () => {
    const { subject, html, text } = generateMaturityEmailHtml({
      to: 'investor@example.com',
      recipientName: 'Vaibhav',
      bankName: 'HDFC Bank',
      accountNumber: 'FD-1001',
      principalAmount: 100000,
      maturityAmount: 107500,
      maturityDate: 'Dec 5, 2026',
      daysRemaining: 0,
      eventType: 'MATURED_TODAY',
    });

    expect(subject).toContain('HDFC Bank');
    expect(subject).toContain('Matured Today');
    expect(html).toContain('HDFC Bank');
    expect(html).toContain('FD-1001');
    expect(html).toContain('MATURED TODAY');
    expect(html).toContain('@media only screen and (max-width: 600px)');
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).not.toContain('display: flex');
    expect(text).toContain('HDFC Bank (FD-1001)');
  });

  it('generates a single consolidated digest when multiple FDs mature across thresholds', () => {
    const { subject, html, text } = generateMaturityDigestEmailHtml({
      to: 'investor@example.com',
      recipientName: 'Vaibhav <Admin>',
      currencySymbol: '₹',
      appUrl: 'https://assetpulse.example.com/',
      deposits: [
        {
          bankName: 'Axis Bank',
          accountNumber: 'FD-7D-200',
          principalAmount: 50000,
          maturityAmount: 53000,
          maturityDate: 'Dec 10, 2026',
          daysRemaining: 5,
          eventType: 'MATURING_7_DAYS',
        },
        {
          bankName: 'HDFC Bank',
          accountNumber: 'FD-0D-100',
          principalAmount: 100000,
          maturityAmount: 107500,
          maturityDate: 'Dec 5, 2026',
          daysRemaining: 0,
          eventType: 'MATURED_TODAY',
        },
        {
          bankName: 'SBI & Co <Branch>',
          accountNumber: 'FD-0D-101',
          principalAmount: 200000,
          maturityAmount: 214000,
          maturityDate: 'Dec 5, 2026',
          daysRemaining: 0,
          eventType: 'MATURED_TODAY',
        },
      ],
    });

    expect(subject).toContain('2 Matured Today');
    expect(subject).toContain('1 Upcoming');
    expect(html).toContain('Consolidated Maturity Digest');
    expect(html).toContain('3 FDs');
    expect(html).toContain('2 matured');
    expect(html).toContain('1 upcoming');
    expect(html).toContain('https://assetpulse.example.com/dashboard');
    // Escapes HTML characters safely
    expect(html).toContain('Vaibhav &lt;Admin&gt;');
    expect(html).toContain('SBI &amp; Co &lt;Branch&gt;');
    expect(html).not.toContain('<Admin>');

    // Matured today cards should be ordered before 7-day upcoming card
    const idxHdfc = html.indexOf('FD-0D-100');
    const idxSbi = html.indexOf('FD-0D-101');
    const idxAxis = html.indexOf('FD-7D-200');
    expect(idxHdfc).toBeLessThan(idxAxis);
    expect(idxSbi).toBeLessThan(idxAxis);

    expect(text).toContain('Summary: 3 deposit(s) (2 matured, 1 upcoming)');
    expect(text).toContain('https://assetpulse.example.com/dashboard');
  });

  it('determines request-aware Secure cookie behavior for HTTP self-hosted vs HTTPS deployments', () => {
    const httpReq = new Request('http://192.168.1.50:3000/api/auth/login');
    const httpsReq = new Request('https://assetpulse.example.com/api/auth/login');
    const proxiedHttpsReq = new Request('http://127.0.0.1:3000/api/auth/login', {
      headers: { 'x-forwarded-proto': 'https' },
    });

    expect(shouldUseSecureCookie(httpReq)).toBe(false);
    expect(shouldUseSecureCookie(httpsReq)).toBe(true);
    expect(shouldUseSecureCookie(proxiedHttpsReq)).toBe(true);
  });
});

describe('Unit Test: Batch Email Dispatch in scanMaturityAlertsForUser', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('dispatches exactly ONE consolidated email even when multiple FDs trigger maturity alerts', async () => {
    const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'msg-1' });
    const createTransportMock = vi.fn(() => ({ sendMail: sendMailMock }));

    vi.doMock('nodemailer', () => ({
      default: { createTransport: createTransportMock },
      createTransport: createTransportMock,
    }));

    const insertNotificationMock = vi.fn().mockResolvedValue({ error: null });
    const updateDepositMock = vi.fn(() => ({ eq: vi.fn().mockResolvedValue({ error: null }) }));

    const now = new Date();
    const todayIso = now.toISOString();
    const startIso = new Date(now.getTime() - 365 * 86400000).toISOString();
    const in5DaysIso = new Date(now.getTime() + 5 * 86400000).toISOString();

    const depositsData = [
      {
        id: 'dep-1',
        userId: 'user-1',
        bankName: 'HDFC Bank',
        accountNumber: 'FD-111',
        principalAmount: 100000,
        annualRate: 7.0,
        compoundingFrequency: 'QUARTERLY',
        startDate: startIso,
        maturityDate: todayIso,
        status: 'ACTIVE',
        user: { id: 'user-1', email: 'owner@example.com', name: 'Owner' },
      },
      {
        id: 'dep-2',
        userId: 'user-1',
        bankName: 'ICICI Bank',
        accountNumber: 'FD-222',
        principalAmount: 150000,
        annualRate: 7.2,
        compoundingFrequency: 'QUARTERLY',
        startDate: startIso,
        maturityDate: todayIso,
        status: 'ACTIVE',
        user: { id: 'user-1', email: 'owner@example.com', name: 'Owner' },
      },
      {
        id: 'dep-3',
        userId: 'user-1',
        bankName: 'SBI Bank',
        accountNumber: 'FD-333',
        principalAmount: 50000,
        annualRate: 6.5,
        compoundingFrequency: 'QUARTERLY',
        startDate: startIso,
        maturityDate: in5DaysIso,
        status: 'ACTIVE',
        user: { id: 'user-1', email: 'owner@example.com', name: 'Owner' },
      },
    ];

    const settingsData = {
      userId: 'user-1',
      emailAlertsEnabled: true,
      emailProvider: 'custom_smtp',
      emailTo: 'alerts@example.com',
      smtpHost: 'smtp.example.com',
      smtpPort: 587,
      smtpSecure: false,
      smtpUser: 'mailer@example.com',
      smtpPassword: 'secret-password',
      smtpFrom: 'mailer@example.com',
      telegramAlertsEnabled: false,
      notifyMaturedToday: true,
      notify7Days: true,
      notify14Days: true,
      notify30Days: false,
    };

    let userSettingsQueryCount = 0;

    vi.doMock('@/lib/db', () => ({
      supabase: {
        from: (table: string) => {
          if (table === 'fixed_deposits') {
            return {
              select: () => ({
                eq: () => ({
                  in: async () => ({ data: depositsData, error: null }),
                }),
              }),
              update: updateDepositMock,
            };
          }
          if (table === 'notifications') {
            return {
              select: () => ({
                in: async () => ({ data: [], error: null }),
              }),
              insert: insertNotificationMock,
            };
          }
          if (table === 'user_settings') {
            userSettingsQueryCount += 1;
            return {
              select: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: settingsData, error: null }),
                }),
              }),
            };
          }
          return {};
        },
      },
    }));

    const { scanMaturityAlertsForUser } = await import('@/lib/notifications');
    const result = await scanMaturityAlertsForUser('user-1', {
      currentDate: now,
      dispatchWebhooks: false,
    });

    expect(result.notificationsCreated).toBe(3);
    expect(insertNotificationMock).toHaveBeenCalledTimes(3);
    expect(userSettingsQueryCount).toBe(1);
    expect(sendMailMock).toHaveBeenCalledTimes(1);

    const sentMailArgs = sendMailMock.mock.calls[0][0];
    expect(sentMailArgs.to).toBe('alerts@example.com');
    expect(sentMailArgs.subject).toContain('2 Matured Today');
    expect(sentMailArgs.subject).toContain('1 Upcoming');
    expect(sentMailArgs.html).toContain('FD-111');
    expect(sentMailArgs.html).toContain('FD-222');
    expect(sentMailArgs.html).toContain('FD-333');
  });
});
