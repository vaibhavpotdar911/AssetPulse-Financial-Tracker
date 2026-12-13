import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { encryptSecret, decryptSecret } from '@/lib/crypto';
import { withAuth } from '@/lib/session';
import { verifyEmailConnection, sendMaturityDigestEmail } from '@/lib/email';
import { verifyTelegramCredentials, sendTelegramMaturityAlert } from '@/lib/telegram';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/settings/notifications
 * Retrieves current user's email and telegram notification settings.
 */
export const GET = withAuth(async (request: NextRequest, { user }) => {
  try {
    let { data: settings } = await supabase
      .from('user_settings')
      .select('*')
      .eq('userId', user.id)
      .maybeSingle();

    if (!settings) {
      const { data: created, error: createErr } = await supabase
        .from('user_settings')
        .insert({
          id: crypto.randomUUID(),
          userId: user.id,
          emailTo: user.email,
        })
        .select('*')
        .single();
      if (createErr) throw new Error(createErr.message);
      settings = created;
    }

    return NextResponse.json({
      success: true,
      settings: {
        ...settings,
        // Mask passwords on fetch
        smtpPassword: settings.smtpPassword ? '••••••••' : '',
        telegramBotToken: settings.telegramBotToken ? '••••••••' : '',
      },
    });
  } catch (err: any) {
    console.error('Error fetching notification settings:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to retrieve notification settings' },
      { status: 500 }
    );
  }
});

/**
 * PUT /api/settings/notifications
 * Updates user's email and telegram notification configuration.
 */
export const PUT = withAuth(async (request: NextRequest, { user }) => {
  try {
    const body = await request.json();

    const { data: existing } = await supabase
      .from('user_settings')
      .select('*')
      .eq('userId', user.id)
      .maybeSingle();

    const isResend = body.emailProvider === 'resend';
    const updateData: any = {
      emailAlertsEnabled: Boolean(body.emailAlertsEnabled),
      emailProvider: body.emailProvider || 'custom_smtp',
      emailTo: body.emailTo?.trim() || user.email,
      smtpHost: isResend ? 'smtp.resend.com' : (body.smtpHost?.trim() || null),
      smtpPort: isResend ? 465 : (body.smtpPort ? parseInt(body.smtpPort, 10) : 587),
      smtpSecure: isResend ? true : Boolean(body.smtpSecure),
      smtpUser: isResend ? 'resend' : (body.smtpUser?.trim() || null),
      smtpFrom: body.smtpFrom?.trim() || null,

      telegramAlertsEnabled: Boolean(body.telegramAlertsEnabled),
      telegramChatId: body.telegramChatId?.trim() || null,

      notifyMaturedToday: body.notifyMaturedToday ?? true,
      notify7Days: body.notify7Days ?? true,
      notify14Days: body.notify14Days ?? true,
      notify30Days: body.notify30Days ?? false,
    };

    // Only update passwords/tokens if new values were provided (not masked)
    if (body.smtpPassword && body.smtpPassword !== '••••••••') {
      updateData.smtpPassword = encryptSecret(body.smtpPassword);
    }
    if (body.telegramBotToken && body.telegramBotToken !== '••••••••') {
      updateData.telegramBotToken = encryptSecret(body.telegramBotToken.trim());
    }

    let updated: any;
    if (existing) {
      const { data, error: updErr } = await supabase
        .from('user_settings')
        .update({ ...updateData, updatedAt: new Date().toISOString() })
        .eq('userId', user.id)
        .select('*')
        .single();
      if (updErr) throw new Error(updErr.message);
      updated = data;
    } else {
      const { data, error: insErr } = await supabase
        .from('user_settings')
        .insert({
          id: crypto.randomUUID(),
          userId: user.id,
          ...updateData,
          smtpPassword: body.smtpPassword && body.smtpPassword !== '••••••••' ? encryptSecret(body.smtpPassword) : null,
          telegramBotToken: body.telegramBotToken && body.telegramBotToken !== '••••••••' ? encryptSecret(body.telegramBotToken.trim()) : null,
        })
        .select('*')
        .single();
      if (insErr) throw new Error(insErr.message);
      updated = data;
    }

    return NextResponse.json({
      success: true,
      settings: {
        ...updated,
        smtpPassword: updated.smtpPassword ? '••••••••' : '',
        telegramBotToken: updated.telegramBotToken ? '••••••••' : '',
      },
    });
  } catch (err: any) {
    console.error('Error saving notification settings:', err);
    return NextResponse.json(
      { success: false, error: 'Failed to update notification settings' },
      { status: 500 }
    );
  }
});

/**
 * POST /api/settings/notifications
 * Action dispatcher for testing email or telegram connectivity.
 * Payload: { action: 'test-email' | 'test-telegram', ...credentials }
 */
export const POST = withAuth(async (request: NextRequest, { user }) => {
  try {
    const body = await request.json();
    const action = body.action;

    const { data: existingSettings } = await supabase
      .from('user_settings')
      .select('*')
      .eq('userId', user.id)
      .maybeSingle();

    if (action === 'test-email') {
      const isResend = body.emailProvider === 'resend' || existingSettings?.emailProvider === 'resend';
      const host = isResend ? 'smtp.resend.com' : (body.smtpHost || existingSettings?.smtpHost);
      const port = isResend ? 465 : (body.smtpPort ? parseInt(body.smtpPort, 10) : existingSettings?.smtpPort || 587);
      const userParam = isResend ? 'resend' : (body.smtpUser || existingSettings?.smtpUser);
      const password = (body.smtpPassword && body.smtpPassword !== '••••••••')
        ? body.smtpPassword
        : decryptSecret(existingSettings?.smtpPassword);
      const from = body.smtpFrom || existingSettings?.smtpFrom || userParam;
      const to = body.emailTo || existingSettings?.emailTo || user.email;

      if (!host || !userParam || !password || !from) {
        return NextResponse.json(
          { success: false, error: isResend ? 'Resend API Key and From address are required for email test.' : 'SMTP Host, User, Password, and From address are required for email test.' },
          { status: 400 }
        );
      }

      const secure = isResend ? true : Boolean(body.smtpSecure ?? existingSettings?.smtpSecure);

      // 1. Verify connection
      const verifyRes = await verifyEmailConnection({
        host,
        port,
        secure,
        user: userParam,
        password,
        from,
      });

      if (!verifyRes.success) {
        return NextResponse.json({ success: false, error: verifyRes.error }, { status: 400 });
      }

      // 2. Dispatch a sample consolidated multi-deposit test email
      const todayLabel = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const upcomingLabel = new Date(Date.now() + 5 * 86400000).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' });
      const sendRes = await sendMaturityDigestEmail(
        {
          host,
          port,
          secure,
          user: userParam,
          password,
          from,
        },
        {
          to,
          recipientName: user.name || 'AssetPulse User',
          currencySymbol: '₹',
          deposits: [
            {
              bankName: 'HDFC Bank (Sample Test)',
              accountNumber: 'FD-SAMPLE-9901',
              principalAmount: 100000,
              maturityAmount: 107500,
              maturityDate: todayLabel,
              daysRemaining: 0,
              eventType: 'MATURED_TODAY',
            },
            {
              bankName: 'State Bank of India (Sample Test)',
              accountNumber: 'FD-SAMPLE-4412',
              principalAmount: 250000,
              maturityAmount: 267800,
              maturityDate: upcomingLabel,
              daysRemaining: 5,
              eventType: 'MATURING_7_DAYS',
            },
          ],
        }
      );

      if (!sendRes.success) {
        return NextResponse.json({ success: false, error: sendRes.error }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        message: `Test email successfully sent to ${to}! Check your inbox.`,
      });
    }

    if (action === 'test-telegram') {
      const botToken = (body.telegramBotToken && body.telegramBotToken !== '••••••••')
        ? body.telegramBotToken.trim()
        : decryptSecret(existingSettings?.telegramBotToken);
      const chatId = body.telegramChatId?.trim() || existingSettings?.telegramChatId;

      if (!botToken || !chatId) {
        return NextResponse.json(
          { success: false, error: 'Telegram Bot Token and Chat ID are required.' },
          { status: 400 }
        );
      }

      const verifyRes = await verifyTelegramCredentials({ botToken, chatId });
      if (!verifyRes.success) {
        return NextResponse.json({ success: false, error: verifyRes.error }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        message: `Successfully sent test ping to Telegram! Bot: ${verifyRes.botName}`,
      });
    }

    return NextResponse.json({ success: false, error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    console.error('Error testing notification service:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Internal test error' },
      { status: 500 }
    );
  }
});
