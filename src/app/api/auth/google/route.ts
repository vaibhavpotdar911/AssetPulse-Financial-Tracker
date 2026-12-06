import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { supabase } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  getRequestSessionCookieOptions,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const GOOGLE_JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/oauth2/v3/certs')
);

/**
 * POST /api/auth/google
 * Verifies a Google Identity Services (One Tap / Sign-In Button) ID token,
 * links or creates the user account, and sets the AssetPulse session cookie.
 */
export async function POST(request: NextRequest) {
  try {
    const clientIp =
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      request.headers.get('x-real-ip') ||
      'unknown';
    const rl = checkRateLimit(`google-auth:${clientIp}`, 20, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Too many authentication attempts. Please try again later.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSeconds) } }
      );
    }

    const googleClientId = (
      process.env.GOOGLE_CLIENT_ID ||
      process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ||
      ''
    ).trim();

    if (!googleClientId) {
      return NextResponse.json(
        { error: 'Google Sign-In is not configured on this server.' },
        { status: 503 }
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

    const credential = typeof body?.credential === 'string' ? body.credential.trim() : '';
    if (!credential) {
      return NextResponse.json(
        { error: 'Google credential token is required.' },
        { status: 400 }
      );
    }

    // Cryptographically verify Google ID token against Google's public JWKS
    let payload: any;
    try {
      const verified = await jwtVerify(credential, GOOGLE_JWKS, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: googleClientId,
      });
      payload = verified.payload;
    } catch {
      return NextResponse.json(
        { error: 'Invalid or expired Google sign-in token.' },
        { status: 401 }
      );
    }

    const email = typeof payload?.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const googleSub = typeof payload?.sub === 'string' ? payload.sub.trim() : '';
    const emailVerified = Boolean(payload?.email_verified);
    const googleName = typeof payload?.name === 'string' ? payload.name.trim() : null;

    if (!email || !googleSub || !emailVerified) {
      return NextResponse.json(
        { error: 'Google account email must be verified.' },
        { status: 403 }
      );
    }

    // Look up existing user by googleId or email (seamless linking for existing accounts)
    const { data: existingByGoogle } = await supabase
      .from('users')
      .select('id, email, name, googleId, authProvider, createdAt')
      .eq('googleId', googleSub)
      .maybeSingle();

    let user = existingByGoogle;

    if (!user) {
      const { data: existingByEmail, error: emailLookupErr } = await supabase
        .from('users')
        .select('id, email, name, googleId, authProvider, createdAt')
        .eq('email', email)
        .maybeSingle();

      if (emailLookupErr) {
        throw new Error(emailLookupErr.message);
      }

      if (existingByEmail) {
        // Link Google account to existing email-based user
        const { data: updatedUser, error: linkErr } = await supabase
          .from('users')
          .update({
            googleId: googleSub,
            name: existingByEmail.name || googleName || email.split('@')[0],
            updatedAt: new Date().toISOString(),
          })
          .eq('id', existingByEmail.id)
          .select('id, email, name, googleId, authProvider, createdAt')
          .single();

        if (linkErr) throw new Error(linkErr.message);
        user = updatedUser;
      }
    }

    if (!user) {
      // Check registration policy for brand-new Google users
      if (process.env.ALLOW_REGISTRATION === 'false') {
        return NextResponse.json(
          { error: 'Registration is currently disabled. Please contact the administrator.' },
          { status: 403 }
        );
      }

      const now = new Date().toISOString();
      const { data: createdUser, error: createErr } = await supabase
        .from('users')
        .insert({
          id: crypto.randomUUID(),
          email,
          password: null,
          name: googleName || email.split('@')[0],
          googleId: googleSub,
          authProvider: 'google',
          createdAt: now,
          updatedAt: now,
        })
        .select('id, email, name, googleId, authProvider, createdAt')
        .single();

      if (createErr || !createdUser) {
        throw new Error(createErr?.message || 'Failed to create Google user');
      }

      user = createdUser;
    }

    const token = await createSessionToken({
      id: user.id,
      email: user.email,
      name: user.name,
    });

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

    response.cookies.set(
      SESSION_COOKIE_NAME,
      token,
      getRequestSessionCookieOptions(request)
    );

    return response;
  } catch (error: any) {
    console.error('[API /api/auth/google POST] Internal Error:', error);
    return NextResponse.json(
      { error: 'Failed to authenticate with Google.' },
      { status: 500 }
    );
  }
}
