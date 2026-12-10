import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabase, getDatabaseType, getSafeDatabaseHost } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  hashPassword,
  createSessionToken,
  SESSION_COOKIE_NAME,
  getRequestSessionCookieOptions,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  try {
    if (process.env.ALLOW_REGISTRATION === 'false') {
      return NextResponse.json(
        { error: 'Public registration is disabled on this server.' },
        { status: 403 }
      );
    }

    const clientIp =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';
    const rl = checkRateLimit(`register:${clientIp}`, 5, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many registration attempts. Please try again later.' },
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

    const { email, password, name } = body || {};

    // 1. Validate email
    if (!email || typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      return NextResponse.json(
        { error: 'A valid email address is required.' },
        { status: 400 }
      );
    }

    // 2. Validate password length
    if (!password || typeof password !== 'string' || password.length < 8) {
      return NextResponse.json(
        { error: 'Password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedName = typeof name === 'string' && name.trim() ? name.trim() : null;

    // 3. Check for existing user
    const { data: existingUser, error: lookupErr } = await supabase
      .from('users')
      .select('id')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (lookupErr) {
      throw new Error(lookupErr.message);
    }

    if (existingUser) {
      return NextResponse.json(
        { error: 'An account with this email already exists.' },
        { status: 409 }
      );
    }

    // 4. Hash password
    const hashedPassword = await hashPassword(password);

    // 5. Create user in database
    const { data: newUser, error: createErr } = await supabase
      .from('users')
      .insert({
        id: crypto.randomUUID(),
        email: normalizedEmail,
        password: hashedPassword,
        name: normalizedName,
      })
      .select('id, email, name, createdAt')
      .single();

    if (createErr || !newUser) {
      throw new Error(createErr?.message || 'Failed to create user');
    }

    // Best-effort initialize default per-user notification settings
    try {
      await supabase.from('user_settings').insert({
        id: crypto.randomUUID(),
        userId: newUser.id,
        emailTo: newUser.email,
      });
    } catch {
      // Lazy creation fallback in /api/settings/notifications handles this if skipped
    }

    // 6. Generate session token
    const token = await createSessionToken({
      id: newUser.id,
      email: newUser.email,
      name: newUser.name,
    });

    // 7. Prepare response (compatible with both res.data.user and res.data directly)
    const response = NextResponse.json(
      {
        success: true,
        user: {
          id: newUser.id,
          email: newUser.email,
          name: newUser.name,
          createdAt: newUser.createdAt,
        },
        id: newUser.id,
        email: newUser.email,
        name: newUser.name,
      },
      { status: 201 }
    );

    // 8. Set session cookie
    response.cookies.set(SESSION_COOKIE_NAME, token, getRequestSessionCookieOptions(request));

    return response;
  } catch (error: any) {
    console.error('[API /api/auth/register] Internal Error:', {
      name: error?.name,
      code: error?.code,
      clientVersion: error?.clientVersion,
      message: error?.message,
      hasDbUrl: Boolean(process.env.DATABASE_URL),
      dbType: getDatabaseType(),
      target: getSafeDatabaseHost(),
    });

    return NextResponse.json(
      { error: 'An unexpected error occurred during registration.' },
      { status: 500 }
    );
  }
}
