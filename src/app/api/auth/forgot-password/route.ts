import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  createPasswordResetToken,
  PASSWORD_RESET_TTL_MINUTES,
  resolveAppBaseUrl,
} from '@/lib/password-reset';
import {
  resolveSystemEmailConfig,
  buildEmailConfigFromUserSettings,
  sendPasswordResetEmail,
} from '@/lib/email';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GENERIC_SUCCESS_MESSAGE =
  "If an account exists for that email address, we've sent password reset instructions.";

function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}

/**
 * POST /api/auth/forgot-password
 * Initiates a password reset flow by emailing a short-lived, single-use reset link.
 * Always returns a generic 200 response for valid email inputs to prevent user enumeration.
 */
export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const ipLimit = checkRateLimit(`forgot-password:ip:${clientIp}`, 5, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many password reset requests. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(ipLimit.retryAfterSeconds) } }
      );
    }

    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { error: 'Invalid JSON request payload.' },
        { status: 400 }
      );
    }

    const rawEmail = typeof body?.email === 'string' ? body.email.trim() : '';
    if (!rawEmail || rawEmail.length > 254 || !EMAIL_REGEX.test(rawEmail)) {
      return NextResponse.json(
        { error: 'Please enter a valid email address.' },
        { status: 400 }
      );
    }

    const normalizedEmail = rawEmail.toLowerCase();

    const emailLimit = checkRateLimit(
      `forgot-password:email:${normalizedEmail}`,
      3,
      15 * 60 * 1000
    );
    if (!emailLimit.allowed) {
      return NextResponse.json(
        { error: 'Too many password reset requests for this email. Please wait before trying again.' },
        { status: 429, headers: { 'Retry-After': String(emailLimit.retryAfterSeconds) } }
      );
    }

    const { data: user, error: lookupErr } = await supabase
      .from('users')
      .select('id, email, name, password')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (lookupErr) {
      throw new Error(lookupErr.message);
    }

    if (!user) {
      return NextResponse.json(
        { success: true, message: GENERIC_SUCCESS_MESSAGE },
        { status: 200 }
      );
    }

    let emailConfig = resolveSystemEmailConfig();
    if (!emailConfig) {
      const { data: userSettings } = await supabase
        .from('user_settings')
        .select('emailProvider, smtpHost, smtpPort, smtpSecure, smtpUser, smtpPassword, smtpFrom')
        .eq('userId', user.id)
        .maybeSingle();

      emailConfig = buildEmailConfigFromUserSettings(userSettings);
    }

    if (!emailConfig) {
      console.warn(
        `[API /api/auth/forgot-password] Email transport is not configured for user ${user.id}. Configure SMTP_* / RESEND_API_KEY env vars or user email settings.`
      );
      return NextResponse.json(
        { success: true, message: GENERIC_SUCCESS_MESSAGE },
        { status: 200 }
      );
    }

    const token = await createPasswordResetToken({
      userId: user.id,
      email: user.email,
      passwordHash: user.password,
    });

    const baseUrl = resolveAppBaseUrl(request);
    const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(token)}`;

    const sendRes = await sendPasswordResetEmail(emailConfig, {
      to: user.email,
      recipientName: user.name ?? undefined,
      resetUrl,
      expiresInMinutes: PASSWORD_RESET_TTL_MINUTES,
    });

    if (!sendRes.success) {
      console.error('[API /api/auth/forgot-password] Failed to send reset email:', sendRes.error);
    }

    return NextResponse.json(
      { success: true, message: GENERIC_SUCCESS_MESSAGE },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[API /api/auth/forgot-password] Internal Error:', {
      name: error?.name,
      message: error?.message,
    });
    return NextResponse.json(
      { error: 'An unexpected error occurred while processing your request.' },
      { status: 500 }
    );
  }
}
