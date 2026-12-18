import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  hashPassword,
  SESSION_COOKIE_NAME,
  getRequestClearCookieOptions,
} from '@/lib/auth';
import {
  verifyPasswordResetToken,
  verifyPasswordFingerprint,
  maskEmail,
} from '@/lib/password-reset';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const INVALID_LINK_MESSAGE = 'This password reset link is invalid or has expired.';

function getClientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    request.headers.get('x-real-ip') ||
    'unknown'
  );
}

interface VerifiedResetUser {
  id: string;
  email: string;
  name: string | null;
  password: string | null;
}

async function loadValidatedResetUser(token: string): Promise<VerifiedResetUser | null> {
  const tokenPayload = await verifyPasswordResetToken(token);
  if (!tokenPayload) {
    return null;
  }

  const { data: user, error: lookupErr } = await supabase
    .from('users')
    .select('id, email, name, password')
    .eq('id', tokenPayload.userId)
    .maybeSingle();

  if (lookupErr) {
    throw new Error(lookupErr.message);
  }

  if (!user) {
    return null;
  }

  if ((user.email || '').trim().toLowerCase() !== tokenPayload.email) {
    return null;
  }

  if (!verifyPasswordFingerprint(user.password, tokenPayload.pwdFp)) {
    return null;
  }

  return user;
}

/**
 * GET /api/auth/reset-password?token=...
 * Validates a reset token before the user fills out the new password form.
 */
export async function GET(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rl = checkRateLimit(`reset-password-verify:${clientIp}`, 20, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { valid: false, error: 'Too many verification attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const token = request.nextUrl.searchParams.get('token')?.trim() || '';
    if (!token) {
      return NextResponse.json(
        { valid: false, error: 'Password reset token is missing.' },
        { status: 400 }
      );
    }

    const user = await loadValidatedResetUser(token);
    if (!user) {
      return NextResponse.json(
        { valid: false, error: INVALID_LINK_MESSAGE },
        { status: 400 }
      );
    }

    return NextResponse.json(
      {
        valid: true,
        maskedEmail: maskEmail(user.email),
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[API /api/auth/reset-password GET] Internal Error:', {
      name: error?.name,
      message: error?.message,
    });
    return NextResponse.json(
      { valid: false, error: 'Unable to verify password reset link.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/auth/reset-password
 * Atomically updates the user's password and invalidates the single-use reset token.
 */
export async function POST(request: NextRequest) {
  try {
    const clientIp = getClientIp(request);
    const rl = checkRateLimit(`reset-password:${clientIp}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many password reset attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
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

    const token = typeof body?.token === 'string' ? body.token.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const confirmPassword =
      typeof body?.confirmPassword === 'string' ? body.confirmPassword : undefined;

    if (!token) {
      return NextResponse.json(
        { error: 'Password reset token is required.' },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: 'Password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    if (password.length > 128) {
      return NextResponse.json(
        { error: 'Password must not exceed 128 characters.' },
        { status: 400 }
      );
    }

    if (confirmPassword !== undefined && password !== confirmPassword) {
      return NextResponse.json(
        { error: 'Passwords do not match.' },
        { status: 400 }
      );
    }

    const user = await loadValidatedResetUser(token);
    if (!user) {
      return NextResponse.json(
        { error: INVALID_LINK_MESSAGE },
        { status: 400 }
      );
    }

    const newHashedPassword = await hashPassword(password);

    // Atomic optimistic-concurrency update prevents concurrent token replay
    let updateQuery = supabase
      .from('users')
      .update({
        password: newHashedPassword,
        updatedAt: new Date().toISOString(),
      })
      .eq('id', user.id);

    updateQuery =
      user.password === null
        ? updateQuery.is('password', null)
        : updateQuery.eq('password', user.password);

    const { data: updatedUser, error: updateErr } = await updateQuery
      .select('id, email')
      .maybeSingle();

    if (updateErr) {
      throw new Error(updateErr.message);
    }

    if (!updatedUser) {
      return NextResponse.json(
        { error: INVALID_LINK_MESSAGE },
        { status: 400 }
      );
    }

    const response = NextResponse.json(
      {
        success: true,
        message: 'Your password has been reset successfully. You can now sign in with your new password.',
      },
      { status: 200 }
    );

    // Clear any stale session cookie in the current browser
    response.cookies.set(SESSION_COOKIE_NAME, '', getRequestClearCookieOptions(request));

    return response;
  } catch (error: any) {
    console.error('[API /api/auth/reset-password POST] Internal Error:', {
      name: error?.name,
      message: error?.message,
    });
    return NextResponse.json(
      { error: 'An unexpected error occurred while resetting your password.' },
      { status: 500 }
    );
  }
}
