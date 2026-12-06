import { NextRequest, NextResponse } from 'next/server';
import { supabase, getDatabaseType, getSafeDatabaseHost } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  verifyPassword,
  createSessionToken,
  SESSION_COOKIE_NAME,
  getRequestSessionCookieOptions,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Standard 10-round bcrypt hash used for constant-time dummy verification on invalid emails
const DUMMY_BCRYPT_HASH = '$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy';

export async function POST(request: NextRequest) {
  try {
    const clientIp =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';
    const rl = checkRateLimit(`login:${clientIp}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many login attempts. Please try again later.' },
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

    const { email, password } = body || {};

    if (!email || typeof email !== 'string' || !password || typeof password !== 'string') {
      return NextResponse.json(
        { error: 'Email and password are required.' },
        { status: 400 }
      );
    }

    const normalizedEmail = email.trim().toLowerCase();

    // 1. Find user by email
    const { data: user, error: lookupErr } = await supabase
      .from('users')
      .select('*')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (lookupErr) {
      throw new Error(lookupErr.message);
    }

    // 2. Constant-time password verification to prevent timing-based user enumeration
    let isPasswordValid = false;
    if (user && user.password) {
      isPasswordValid = await verifyPassword(password, user.password);
    } else {
      await verifyPassword(password, DUMMY_BCRYPT_HASH);
    }

    if (!user || !isPasswordValid) {
      if (user && !user.password) {
        return NextResponse.json(
          { error: 'This account uses Google Sign-In. Please continue with Google.' },
          { status: 401 }
        );
      }
      return NextResponse.json(
        { error: 'Invalid email or password.' },
        { status: 401 }
      );
    }

    // 3. Generate session token
    const token = await createSessionToken({
      id: user.id,
      email: user.email,
      name: user.name,
    });

    // 4. Return user profile and session cookie
    const response = NextResponse.json(
      {
        success: true,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          createdAt: user.createdAt,
        },
        id: user.id,
        email: user.email,
        name: user.name,
      },
      { status: 200 }
    );

    response.cookies.set(SESSION_COOKIE_NAME, token, getRequestSessionCookieOptions(request));

    return response;
  } catch (error: any) {
    console.error('[API /api/auth/login] Internal Error:', {
      name: error?.name,
      code: error?.code,
      clientVersion: error?.clientVersion,
      message: error?.message,
      hasDbUrl: Boolean(process.env.DATABASE_URL),
      dbType: getDatabaseType(),
      target: getSafeDatabaseHost(),
    });

    return NextResponse.json(
      { error: 'An unexpected error occurred during login.' },
      { status: 500 }
    );
  }
}
