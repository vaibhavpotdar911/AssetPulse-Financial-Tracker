/**
 * AssetPulse - Email Dispatcher Service
 * File: src/lib/email.ts
 * 
 * Supports:
 * - Oracle Cloud Infrastructure (OCI) Email Delivery (Free tier: 3,000 emails/month free)
 * - Custom SMTP, Gmail App Passwords, Brevo, and Resend
 * - Pre-formatted responsive HTML and text templates with FD details
 * - Test email connection verification
 */

import nodemailer from 'nodemailer';
import { decryptSecret } from '@/lib/crypto';

export interface EmailServerConfig {
  provider?: string; // 'oci' | 'custom_smtp' | 'gmail' | 'brevo' | 'resend'
  host: string;
  port: number;
  secure?: boolean;
  user: string;
  password?: string;
  from: string;
}

export interface MaturityEmailItem {
  bankName: string;
  accountNumber: string;
  principalAmount: number;
  maturityAmount: number;
  maturityDate: string;
  daysRemaining: number;
  eventType: string; // 'MATURED_TODAY' | 'MATURING_7_DAYS' | 'MATURING_14_DAYS' | 'MATURING_30_DAYS'
}

export interface DepositEmailPayload extends MaturityEmailItem {
  to: string;
  recipientName?: string;
  currencySymbol?: string;
  appUrl?: string;
}

export interface MaturityDigestEmailPayload {
  to: string;
  recipientName?: string;
  deposits: MaturityEmailItem[];
  currencySymbol?: string;
  appUrl?: string;
}

export interface PasswordResetEmailPayload {
  to: string;
  recipientName?: string;
  resetUrl: string;
  expiresInMinutes?: number;
}

const EVENT_PRIORITY: Record<string, number> = {
  MATURED_TODAY: 0,
  MATURING_7_DAYS: 1,
  MATURING_14_DAYS: 2,
  MATURING_30_DAYS: 3,
};

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(amount: number, symbol: string): string {
  const num = Number(amount || 0);
  const locale = symbol === '₹' ? 'en-IN' : 'en-US';
  return `${symbol}${num.toLocaleString(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function getAlertStyle(item: MaturityEmailItem) {
  const isMatured = item.daysRemaining <= 0 || item.eventType === 'MATURED_TODAY';
  if (isMatured) {
    return {
      isMatured: true,
      badgeBg: '#e11d48',
      badgeText: item.daysRemaining < 0 ? `MATURED (${Math.abs(item.daysRemaining)}D AGO)` : 'MATURED TODAY',
      cardBorder: '#fecdd3',
      pillBg: '#ffe4e6',
      pillText: '#be123c',
      sectionTitle: 'Matured — Immediate Action Recommended',
    };
  }
  if (item.daysRemaining <= 7 || item.eventType === 'MATURING_7_DAYS') {
    return {
      isMatured: false,
      badgeBg: '#d97706',
      badgeText: `${item.daysRemaining} DAY${item.daysRemaining === 1 ? '' : 'S'} LEFT`,
      cardBorder: '#fde68a',
      pillBg: '#fef3c7',
      pillText: '#b45309',
      sectionTitle: 'Maturing Within 7 Days',
    };
  }
  if (item.daysRemaining <= 14 || item.eventType === 'MATURING_14_DAYS') {
    return {
      isMatured: false,
      badgeBg: '#ea580c',
      badgeText: `${item.daysRemaining} DAYS LEFT`,
      cardBorder: '#fed7aa',
      pillBg: '#ffedd5',
      pillText: '#c2410c',
      sectionTitle: 'Maturing Within 14 Days',
    };
  }
  return {
    isMatured: false,
    badgeBg: '#2563eb',
    badgeText: `${item.daysRemaining} DAYS LEFT`,
    cardBorder: '#bfdbfe',
    pillBg: '#dbeafe',
    pillText: '#1d4ed8',
    sectionTitle: 'Upcoming 30-Day Horizon',
  };
}

/**
 * Creates a configured Nodemailer Transporter
 */
export function createEmailTransporter(config: EmailServerConfig) {
  return nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure ?? (config.port === 465),
    auth: {
      user: config.user,
      pass: config.password,
    },
    // Useful for OCI and standard TLS handshakes
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production',
    },
  });
}

/**
 * Verifies email server credentials and connectivity
 */
export async function verifyEmailConnection(config: EmailServerConfig): Promise<{ success: boolean; error?: string }> {
  try {
    const transporter = createEmailTransporter(config);
    await transporter.verify();
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err.message || 'Failed to verify SMTP credentials' };
  }
}

/**
 * Generates an adaptive, email-client-safe HTML + plain-text template for one or multiple FD maturity alerts.
 */
export function generateMaturityDigestEmailHtml(
  payload: MaturityDigestEmailPayload
): { subject: string; html: string; text: string } {
  const symbol = payload.currencySymbol || '₹';
  const sortedDeposits = [...(payload.deposits || [])].sort((a, b) => {
    const pA = EVENT_PRIORITY[a.eventType] ?? 99;
    const pB = EVENT_PRIORITY[b.eventType] ?? 99;
    if (pA !== pB) return pA - pB;
    return a.daysRemaining - b.daysRemaining;
  });

  if (sortedDeposits.length === 0) {
    throw new Error('At least one deposit is required to generate a maturity email.');
  }

  const maturedItems = sortedDeposits.filter(
    (d) => d.daysRemaining <= 0 || d.eventType === 'MATURED_TODAY'
  );
  const upcomingItems = sortedDeposits.filter(
    (d) => d.daysRemaining > 0 && d.eventType !== 'MATURED_TODAY'
  );

  const totalCount = sortedDeposits.length;
  const maturedCount = maturedItems.length;
  const upcomingCount = upcomingItems.length;
  const hasMatured = maturedCount > 0;

  const totalPrincipal = sortedDeposits.reduce((sum, d) => sum + Number(d.principalAmount || 0), 0);
  const totalPayout = sortedDeposits.reduce((sum, d) => sum + Number(d.maturityAmount || 0), 0);
  const totalInterest = Math.max(0, totalPayout - totalPrincipal);

  const formattedTotalPrincipal = formatMoney(totalPrincipal, symbol);
  const formattedTotalPayout = formatMoney(totalPayout, symbol);
  const formattedTotalInterest = formatMoney(totalInterest, symbol);

  let subject: string;
  if (totalCount === 1) {
    const single = sortedDeposits[0];
    subject =
      single.daysRemaining <= 0 || single.eventType === 'MATURED_TODAY'
        ? `🚨 [AssetPulse] Fixed Deposit at ${single.bankName} (${single.accountNumber}) Matured Today`
        : `⏰ [AssetPulse] Fixed Deposit at ${single.bankName} matures in ${single.daysRemaining} day${single.daysRemaining === 1 ? '' : 's'}`;
  } else if (maturedCount > 0 && upcomingCount > 0) {
    subject = `🚨 [AssetPulse] Maturity Digest: ${maturedCount} Matured Today & ${upcomingCount} Upcoming (${formattedTotalPayout} Total)`;
  } else if (maturedCount > 0) {
    subject = `🚨 [AssetPulse] Action Required: ${maturedCount} Fixed Deposits Matured Today (${formattedTotalPayout})`;
  } else {
    subject = `⏰ [AssetPulse] Maturity Digest: ${upcomingCount} Fixed Deposits Maturing Soon (${formattedTotalPayout})`;
  }

  const bannerBg = hasMatured ? '#fff1f2' : '#fffbeb';
  const bannerBorder = hasMatured ? '#e11d48' : '#d97706';
  const bannerTextColor = hasMatured ? '#be123c' : '#b45309';
  const bannerBadgeBg = hasMatured ? '#e11d48' : '#d97706';
  const bannerBadgeLabel =
    totalCount === 1
      ? getAlertStyle(sortedDeposits[0]).badgeText
      : hasMatured
        ? `${maturedCount} MATURED${upcomingCount > 0 ? ` · ${upcomingCount} UPCOMING` : ''}`
        : `${upcomingCount} UPCOMING MATURITIES`;

  const bannerHeadline = hasMatured
    ? totalCount === 1
      ? 'Immediate Action Recommended: Liquidation or Renewal'
      : `${maturedCount} certificate${maturedCount === 1 ? ' has' : 's have'} reached maturity`
    : totalCount === 1
      ? 'Upcoming Fixed Deposit Maturity Reminder'
      : `${upcomingCount} upcoming maturity alerts in your portfolio`;

  const preheader =
    totalCount === 1
      ? `${sortedDeposits[0].bankName} (${sortedDeposits[0].accountNumber}) — Payout ${formattedTotalPayout} on ${sortedDeposits[0].maturityDate}.`
      : `${totalCount} fixed deposit updates (${maturedCount} matured, ${upcomingCount} upcoming). Combined payout: ${formattedTotalPayout}.`;

  const rawAppUrl = (
    payload.appUrl ||
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ''
  ).trim();
  const safeAppUrl =
    rawAppUrl && /^https?:\/\//i.test(rawAppUrl) ? rawAppUrl.replace(/\/+$/, '') : '';

  const safeRecipientName = payload.recipientName ? escapeHtml(payload.recipientName) : '';
  const introParagraph =
    totalCount === 1
      ? hasMatured
        ? `Your fixed deposit certificate with <strong>${escapeHtml(sortedDeposits[0].bankName)}</strong> has completed its tenure. Review the payout breakdown below:`
        : `Your fixed deposit certificate with <strong>${escapeHtml(sortedDeposits[0].bankName)}</strong> is scheduled to mature on <strong>${escapeHtml(sortedDeposits[0].maturityDate)}</strong>.`
      : `Here is your consolidated maturity summary across <strong>${totalCount} fixed deposit certificates</strong> in a single digest—no individual follow-up emails were sent for these items.`;

  const depositCardsHtml = sortedDeposits
    .map((item) => {
      const style = getAlertStyle(item);
      const itemPrincipal = formatMoney(item.principalAmount, symbol);
      const itemPayout = formatMoney(item.maturityAmount, symbol);
      const itemInterest = formatMoney(
        Math.max(0, Number(item.maturityAmount || 0) - Number(item.principalAmount || 0)),
        symbol
      );

      return `
        <table role="presentation" cellpadding="0" cellspacing="0" width="100%" class="email-subcard" style="width: 100%; border-collapse: separate; border-spacing: 0; margin: 0 0 14px 0; background-color: #ffffff; border: 1px solid ${style.cardBorder}; border-radius: 12px; overflow: hidden;">
          <tr>
            <td style="padding: 14px 16px 10px 16px; border-bottom: 1px solid #f1f5f9;" class="email-border">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td valign="middle" style="padding: 0 8px 0 0;">
                    <div class="email-text" style="font-size: 15px; font-weight: 700; color: #0f172a; line-height: 1.3;">
                      ${escapeHtml(item.bankName)}
                    </div>
                    <div style="margin-top: 4px;">
                      <span class="email-pill-mono" style="display: inline-block; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; color: #475569; background-color: #f1f5f9; padding: 2px 7px; border-radius: 5px;">
                        ${escapeHtml(item.accountNumber)}
                      </span>
                    </div>
                  </td>
                  <td valign="top" align="right" style="white-space: nowrap;">
                    <span style="display: inline-block; background-color: ${style.pillBg}; color: ${style.pillText}; border: 1px solid ${style.cardBorder}; font-size: 10px; font-weight: 800; padding: 4px 8px; border-radius: 999px; letter-spacing: 0.4px; text-transform: uppercase;">
                      ${escapeHtml(style.badgeText)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 12px 16px;">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="width: 100%; border-collapse: collapse;">
                <tr>
                  <td class="detail-cell" width="50%" valign="top" style="padding: 4px 8px 8px 0;">
                    <div class="email-subtext" style="font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.3px;">Principal</div>
                    <div class="email-text" style="font-size: 14px; font-weight: 700; color: #0f172a; margin-top: 2px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${escapeHtml(itemPrincipal)}</div>
                  </td>
                  <td class="detail-cell" width="50%" valign="top" style="padding: 4px 0 8px 8px;">
                    <div class="email-subtext" style="font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.3px;">Maturity Payout</div>
                    <div style="font-size: 15px; font-weight: 800; color: #059669; margin-top: 2px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${escapeHtml(itemPayout)}</div>
                  </td>
                </tr>
                <tr>
                  <td class="detail-cell" width="50%" valign="top" style="padding: 4px 8px 0 0;">
                    <div class="email-subtext" style="font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.3px;">Interest Earned</div>
                    <div style="font-size: 13px; font-weight: 600; color: #0d9488; margin-top: 2px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">+${escapeHtml(itemInterest)}</div>
                  </td>
                  <td class="detail-cell" width="50%" valign="top" style="padding: 4px 0 0 8px;">
                    <div class="email-subtext" style="font-size: 11px; font-weight: 600; color: #64748b; text-transform: uppercase; letter-spacing: 0.3px;">Maturity Date</div>
                    <div class="email-text" style="font-size: 13px; font-weight: 600; color: #0f172a; margin-top: 2px;">${escapeHtml(item.maturityDate)}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      `;
    })
    .join('');

  const summaryKpiHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" class="email-muted-box" style="width: 100%; border-collapse: separate; border-spacing: 0; margin: 18px 0 22px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px;">
      <tr>
        <td class="kpi-cell" width="33%" valign="top" style="padding: 14px 12px; border-right: 1px solid #e2e8f0;">
          <div class="email-subtext" style="font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">Deposits Alerted</div>
          <div class="email-text" style="font-size: 18px; font-weight: 800; color: #0f172a; margin-top: 3px;">${totalCount} ${totalCount === 1 ? 'FD' : 'FDs'}</div>
          <div class="email-subtext" style="font-size: 11px; color: #64748b; margin-top: 2px;">
            ${maturedCount > 0 ? `${maturedCount} matured` : ''}${maturedCount > 0 && upcomingCount > 0 ? ' · ' : ''}${upcomingCount > 0 ? `${upcomingCount} upcoming` : ''}
          </div>
        </td>
        <td class="kpi-cell" width="33%" valign="top" style="padding: 14px 12px; border-right: 1px solid #e2e8f0;">
          <div class="email-subtext" style="font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b;">${totalCount > 1 ? 'Total Principal' : 'Principal'}</div>
          <div class="email-text" style="font-size: 16px; font-weight: 700; color: #0f172a; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${escapeHtml(formattedTotalPrincipal)}</div>
          <div class="email-subtext" style="font-size: 11px; color: #0d9488; margin-top: 2px;">+${escapeHtml(formattedTotalInterest)} gain</div>
        </td>
        <td class="kpi-cell kpi-last" width="34%" valign="top" style="padding: 14px 12px; background-color: #ecfdf5; border-radius: 0 11px 11px 0;">
          <div style="font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #065f46;">${totalCount > 1 ? 'Combined Payout' : 'Total Payout'}</div>
          <div style="font-size: 17px; font-weight: 800; color: #047857; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">${escapeHtml(formattedTotalPayout)}</div>
          <div style="font-size: 11px; color: #065f46; margin-top: 2px;">Maturity value</div>
        </td>
      </tr>
    </table>
  `;

  const ctaHtml = safeAppUrl
    ? `
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin: 22px 0 8px 0;">
        <tr>
          <td align="center">
            <a href="${escapeHtml(safeAppUrl)}/dashboard" target="_blank" style="display: inline-block; background-color: #059669; color: #ffffff; font-size: 13px; font-weight: 700; text-decoration: none; padding: 12px 24px; border-radius: 10px;">
              Open AssetPulse Portfolio &rarr;
            </a>
          </td>
        </tr>
      </table>
    `
    : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .email-outer-pad { padding: 12px 8px !important; }
      .email-body-pad { padding: 18px 14px !important; }
      .kpi-cell {
        display: block !important;
        width: 100% !important;
        box-sizing: border-box !important;
        border-right: none !important;
        border-bottom: 1px solid #e2e8f0 !important;
        border-radius: 0 !important;
      }
      .kpi-last {
        border-bottom: none !important;
        border-radius: 0 0 11px 11px !important;
      }
      .detail-cell {
        display: block !important;
        width: 100% !important;
        padding: 4px 0 !important;
      }
    }
    @media (prefers-color-scheme: dark) {
      .email-bg { background-color: #090d16 !important; }
      .email-card { background-color: #0f172a !important; border-color: #1e293b !important; }
      .email-subcard { background-color: #111c33 !important; }
      .email-muted-box { background-color: #1e293b !important; border-color: #334155 !important; }
      .email-text { color: #f8fafc !important; }
      .email-subtext { color: #94a3b8 !important; }
      .email-border { border-color: #1e293b !important; }
      .email-pill-mono { background-color: #1e293b !important; color: #cbd5e1 !important; }
      .email-footer { background-color: #0b1120 !important; border-color: #1e293b !important; color: #64748b !important; }
    }
  </style>
</head>
<body class="email-bg" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; color: #1e293b; margin: 0; padding: 0; -webkit-text-size-adjust: 100%;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">
    ${escapeHtml(preheader)}
  </div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="width: 100%; background-color: #f1f5f9; border-collapse: collapse;">
    <tr>
      <td align="center" class="email-outer-pad" style="padding: 24px 12px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="600" class="email-card" style="max-width: 600px; width: 100%; background-color: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #e2e8f0; border-collapse: separate; border-spacing: 0;">
          <!-- Header -->
          <tr>
            <td style="background: linear-gradient(135deg, #08ad6a 0%, #201e51 100%); background-color: #0f5132; padding: 24px 20px; text-align: center; color: #ffffff;">
              <div style="font-size: 22px; font-weight: 800; letter-spacing: -0.4px; color: #ffffff;">AssetPulse</div>
              <div style="margin-top: 4px; font-size: 12px; color: #e2e8f0;">
                ${totalCount > 1 ? 'Consolidated Maturity Digest' : 'Fixed Deposit Maturity Alert'}
              </div>
            </td>
          </tr>

          <!-- Status Banner -->
          <tr>
            <td style="background-color: ${bannerBg}; border-bottom: 2px solid ${bannerBorder}; padding: 14px 20px;">
              <span style="display: inline-block; background-color: ${bannerBadgeBg}; color: #ffffff; font-size: 10px; font-weight: 800; padding: 4px 8px; border-radius: 6px; letter-spacing: 0.5px; text-transform: uppercase; vertical-align: middle;">
                ${escapeHtml(bannerBadgeLabel)}
              </span>
              <span style="display: inline-block; margin-left: 8px; font-size: 13px; font-weight: 700; color: ${bannerTextColor}; vertical-align: middle;">
                ${escapeHtml(bannerHeadline)}
              </span>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td class="email-body-pad" style="padding: 24px 24px 20px 24px;">
              <p class="email-text" style="margin: 0 0 10px 0; font-size: 14px; line-height: 1.6; color: #334155;">
                Hello${safeRecipientName ? ` <strong>${safeRecipientName}</strong>` : ''},
              </p>
              <p class="email-subtext" style="margin: 0 0 6px 0; font-size: 14px; line-height: 1.6; color: #475569;">
                ${introParagraph}
              </p>

              ${summaryKpiHtml}

              <div class="email-subtext" style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; margin: 0 0 10px 0;">
                ${totalCount > 1 ? `Certificate Breakdown (${totalCount})` : 'Certificate Breakdown'}
              </div>

              ${depositCardsHtml}

              ${ctaHtml}

              <p class="email-subtext" style="margin: 16px 0 0 0; font-size: 12px; color: #64748b; line-height: 1.55;">
                Log in to AssetPulse to renew, reinvest, or record closure disposition into your immutable audit ledger. You can manage alert windows in <strong>Settings &rarr; Notifications</strong>.
              </p>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td class="email-footer" style="background-color: #f8fafc; padding: 14px 20px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              AssetPulse Open-Source Portfolio Tracker &bull; Consolidated Automated Digest
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const textLines = [
    `[AssetPulse] ${bannerHeadline}`,
    subject,
    '',
    `Summary: ${totalCount} deposit(s) (${maturedCount} matured, ${upcomingCount} upcoming)`,
    `Total Principal: ${formattedTotalPrincipal}`,
    `Total Payout: ${formattedTotalPayout} (+${formattedTotalInterest} interest)`,
    '',
    ...sortedDeposits.flatMap((item, idx) => {
      const style = getAlertStyle(item);
      return [
        `${idx + 1}. ${item.bankName} (${item.accountNumber}) — ${style.badgeText}`,
        `   Principal: ${formatMoney(item.principalAmount, symbol)} | Payout: ${formatMoney(item.maturityAmount, symbol)} | Maturity Date: ${item.maturityDate}`,
      ];
    }),
    '',
    safeAppUrl
      ? `Manage your portfolio: ${safeAppUrl}/dashboard`
      : 'Log in to AssetPulse to renew or close matured fixed deposits.',
  ];

  return {
    subject,
    html,
    text: textLines.join('\n'),
  };
}

/**
 * Generates adaptive HTML email template for a single FD maturity alert (backward-compatible helper).
 */
export function generateMaturityEmailHtml(payload: DepositEmailPayload): { subject: string; html: string; text: string } {
  return generateMaturityDigestEmailHtml({
    to: payload.to,
    recipientName: payload.recipientName,
    currencySymbol: payload.currencySymbol,
    appUrl: payload.appUrl,
    deposits: [
      {
        bankName: payload.bankName,
        accountNumber: payload.accountNumber,
        principalAmount: payload.principalAmount,
        maturityAmount: payload.maturityAmount,
        maturityDate: payload.maturityDate,
        daysRemaining: payload.daysRemaining,
        eventType: payload.eventType,
      },
    ],
  });
}

/**
 * Dispatches a consolidated email notification covering one or multiple maturing fixed deposits.
 */
export async function sendMaturityDigestEmail(
  config: EmailServerConfig,
  payload: MaturityDigestEmailPayload
): Promise<{ success: boolean; error?: string }> {
  try {
    if (!payload.deposits || payload.deposits.length === 0) {
      return { success: true };
    }
    const transporter = createEmailTransporter(config);
    const { subject, html, text } = generateMaturityDigestEmailHtml(payload);

    await transporter.sendMail({
      from: config.from,
      to: payload.to,
      subject,
      text,
      html,
    });

    return { success: true };
  } catch (err: any) {
    console.error('[AssetPulse Email Dispatch Error]:', err);
    return { success: false, error: err.message || 'Failed to dispatch email' };
  }
}

/**
 * Dispatches an email notification for a deposit (backward-compatible wrapper).
 */
export async function sendMaturityEmail(
  config: EmailServerConfig,
  payload: DepositEmailPayload
): Promise<{ success: boolean; error?: string }> {
  return sendMaturityDigestEmail(config, {
    to: payload.to,
    recipientName: payload.recipientName,
    currencySymbol: payload.currencySymbol,
    appUrl: payload.appUrl,
    deposits: [
      {
        bankName: payload.bankName,
        accountNumber: payload.accountNumber,
        principalAmount: payload.principalAmount,
        maturityAmount: payload.maturityAmount,
        maturityDate: payload.maturityDate,
        daysRemaining: payload.daysRemaining,
        eventType: payload.eventType,
      },
    ],
  });
}

/**
 * Resolves system-wide SMTP / Resend email configuration from environment variables.
 * Returns null when global email transport env vars are not configured.
 */
export function resolveSystemEmailConfig(): EmailServerConfig | null {
  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  const envFrom = (process.env.SMTP_FROM || process.env.EMAIL_FROM || '').trim();

  if (resendApiKey && envFrom) {
    return {
      provider: 'resend',
      host: 'smtp.resend.com',
      port: 465,
      secure: true,
      user: 'resend',
      password: resendApiKey,
      from: envFrom,
    };
  }

  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const password = (process.env.SMTP_PASSWORD || '').trim();
  const rawPort = (process.env.SMTP_PORT || '587').trim();
  const parsedPort = Number.parseInt(rawPort, 10);
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const secureEnv = (process.env.SMTP_SECURE || '').trim().toLowerCase();
  const secure = secureEnv === 'true' ? true : secureEnv === 'false' ? false : port === 465;
  const from = envFrom || user;

  if (host && user && password && from) {
    return {
      provider: (process.env.EMAIL_PROVIDER || 'custom_smtp').trim() || 'custom_smtp',
      host,
      port,
      secure,
      user,
      password,
      from,
    };
  }

  return null;
}

/**
 * Builds an EmailServerConfig from a user_settings row (decrypting smtpPassword).
 */
export function buildEmailConfigFromUserSettings(settings: {
  emailProvider?: string | null;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpSecure?: boolean | null;
  smtpUser?: string | null;
  smtpPassword?: string | null;
  smtpFrom?: string | null;
} | null | undefined): EmailServerConfig | null {
  if (!settings) return null;

  const isResend = settings.emailProvider === 'resend';
  const host = isResend ? 'smtp.resend.com' : (settings.smtpHost || '').trim();
  const port = isResend ? 465 : (settings.smtpPort || 587);
  const secure = isResend ? true : Boolean(settings.smtpSecure ?? port === 465);
  const user = isResend ? 'resend' : (settings.smtpUser || '').trim();
  const password = (decryptSecret(settings.smtpPassword) || '').trim();
  const from = (settings.smtpFrom || (!isResend ? user : '') || '').trim();

  if (!host || !user || !password || !from) {
    return null;
  }

  return {
    provider: settings.emailProvider || 'custom_smtp',
    host,
    port,
    secure,
    user,
    password,
    from,
  };
}

/**
 * Generates an email-client-safe HTML + plain-text password reset email.
 */
export function generatePasswordResetEmailHtml(
  payload: PasswordResetEmailPayload
): { subject: string; html: string; text: string } {
  const expiresInMinutes = payload.expiresInMinutes ?? 30;
  const rawUrl = (payload.resetUrl || '').trim();
  const safeResetUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
  const escapedResetUrl = escapeHtml(safeResetUrl);
  const safeRecipientName = payload.recipientName ? escapeHtml(payload.recipientName) : '';
  const subject = '[AssetPulse] Reset your password';

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${escapeHtml(subject)}</title>
  <style>
    @media only screen and (max-width: 600px) {
      .email-shell { width: 100% !important; }
      .email-pad { padding: 14px !important; }
      .email-header-pad { padding: 20px 18px !important; }
      .email-body-pad { padding: 20px 18px !important; }
    }
    @media (prefers-color-scheme: dark) {
      body, .email-bg { background-color: #020617 !important; }
      .email-card { background-color: #0f172a !important; border-color: #1e293b !important; }
      .email-subcard { background-color: #1e293b !important; border-color: #334155 !important; }
      .email-text { color: #f8fafc !important; }
      .email-subtext { color: #cbd5e1 !important; }
      .email-footer { background-color: #020617 !important; border-color: #1e293b !important; color: #94a3b8 !important; }
    }
  </style>
</head>
<body class="email-bg" style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a;">
  <div style="display: none; max-height: 0; overflow: hidden; opacity: 0; mso-hide: all;">
    Use this secure one-time link to reset your AssetPulse password (valid for ${expiresInMinutes} minutes).
  </div>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" class="email-bg" style="width: 100%; border-collapse: collapse; background-color: #f1f5f9;">
    <tr>
      <td align="center" class="email-pad" style="padding: 28px 16px;">
        <table role="presentation" cellpadding="0" cellspacing="0" width="560" class="email-shell email-card" style="width: 100%; max-width: 560px; border-collapse: separate; border-spacing: 0; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
          <tr>
            <td class="email-header-pad" style="background-color: #0f172a; padding: 24px 28px;">
              <div style="font-size: 11px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #34d399;">
                AssetPulse Security
              </div>
              <div style="font-size: 20px; font-weight: 800; color: #ffffff; margin-top: 6px; line-height: 1.3;">
                Reset Your Password
              </div>
            </td>
          </tr>
          <tr>
            <td class="email-body-pad" style="padding: 26px 28px;">
              <p class="email-text" style="margin: 0 0 12px 0; font-size: 14px; line-height: 1.6; color: #1e293b;">
                Hello${safeRecipientName ? ` <strong>${safeRecipientName}</strong>` : ''},
              </p>
              <p class="email-subtext" style="margin: 0 0 20px 0; font-size: 14px; line-height: 1.6; color: #475569;">
                We received a request to reset the password for your AssetPulse account. Click the button below to choose a new password. This link is valid for <strong>${expiresInMinutes} minutes</strong> and can only be used once.
              </p>

              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin: 22px 0;">
                <tr>
                  <td align="center">
                    <a href="${escapedResetUrl}" target="_blank" rel="noopener noreferrer" style="display: inline-block; background-color: #059669; color: #ffffff; text-decoration: none; font-size: 14px; font-weight: 700; padding: 13px 28px; border-radius: 10px;">
                      Reset Password
                    </a>
                  </td>
                </tr>
              </table>

              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" class="email-subcard" style="margin: 20px 0; background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
                <tr>
                  <td style="padding: 12px 14px;">
                    <div class="email-subtext" style="font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; color: #64748b; margin-bottom: 6px;">
                      Or copy and paste this link into your browser
                    </div>
                    <div style="font-size: 12px; line-height: 1.5; word-break: break-all; color: #059669;">
                      <a href="${escapedResetUrl}" style="color: #059669; text-decoration: underline;">${escapedResetUrl}</a>
                    </div>
                  </td>
                </tr>
              </table>

              <p class="email-subtext" style="margin: 16px 0 0 0; font-size: 12px; line-height: 1.6; color: #64748b;">
                If you didn&apos;t request a password reset, you can safely ignore this email—your current password will remain unchanged.
              </p>
            </td>
          </tr>
          <tr>
            <td class="email-footer" style="background-color: #f8fafc; padding: 14px 20px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0;">
              AssetPulse Financial Portfolio Tracker &bull; Automated Security Message
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  const text = [
    '[AssetPulse] Reset Your Password',
    '',
    `Hello${payload.recipientName ? ` ${payload.recipientName}` : ''},`,
    '',
    `We received a request to reset your AssetPulse password. Open the link below to set a new password (expires in ${expiresInMinutes} minutes, single-use):`,
    '',
    safeResetUrl,
    '',
    'If you did not request a password reset, you can safely ignore this email.',
  ].join('\n');

  return { subject, html, text };
}

/**
 * Dispatches a password reset email using the configured SMTP / Resend transport.
 */
export async function sendPasswordResetEmail(
  config: EmailServerConfig,
  payload: PasswordResetEmailPayload
): Promise<{ success: boolean; error?: string }> {
  try {
    const transporter = createEmailTransporter(config);
    const { subject, html, text } = generatePasswordResetEmailHtml(payload);

    await transporter.sendMail({
      from: config.from,
      to: payload.to,
      subject,
      text,
      html,
    });

    return { success: true };
  } catch (err: any) {
    console.error('[AssetPulse Password Reset Email Error]:', err);
    return { success: false, error: err?.message || 'Failed to dispatch password reset email' };
  }
}
