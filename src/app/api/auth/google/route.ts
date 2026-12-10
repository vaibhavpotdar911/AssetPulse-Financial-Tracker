import crypto from 'crypto';
import https from 'node:https';
import { NextRequest, NextResponse } from 'next/server';
import { createLocalJWKSet, jwtVerify } from 'jose';
import { supabase } from '@/lib/db';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  getRequestSessionCookieOptions,
} from '@/lib/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let cachedJwks: { keys: any[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 60 * 60 * 1000; // 1 hour

async function fetchGoogleJwks(forceRefresh = false): Promise<ReturnType<typeof createLocalJWKSet>> {
  if (!forceRefresh && cachedJwks && Date.now() - cachedJwks.fetchedAt < JWKS_TTL_MS) {
    return createLocalJWKSet({ keys: cachedJwks.keys });
  }

  const jwksJson = await new Promise<any>((resolve, reject) => {
    const req = https.get(
      'https://www.googleapis.com/oauth2/v3/certs',
      { family: 4, timeout: 8000 },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
        res.on('end', () => {
          try {
            if (res.statusCode !== 200) {
              reject(new Error(`Google JWKS HTTP ${res.statusCode}`));
              return;
            }
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Google JWKS request timed out')));
  });

  if (!Array.isArray(jwksJson?.keys)) {
    throw new Error('Invalid Google JWKS payload');
  }

  cachedJwks = { keys: jwksJson.keys, fetchedAt: Date.now() };
  return createLocalJWKSet({ keys: cachedJwks.keys });
}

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
    )
      .trim()
      .replace(/^["']|["']$/g, '');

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

    // Cryptographically verify Google ID token against Google's public JWKS (IPv4-pinned)
    let payload: any;
    try {
      let jwks = await fetchGoogleJwks(false);
      try {
        const verified = await jwtVerify(credential, jwks, {
          issuer: ['https://accounts.google.com', 'accounts.google.com'],
          audience: googleClientId,
          clockTolerance: 60,
        });
        payload = verified.payload;
      } catch (firstErr: any) {
        // Retry once with fresh JWKS in case Google rotated signing keys
        if (firstErr?.code === 'ERR_JWKS_NO_MATCHING_KEY') {
          jwks = await fetchGoogleJwks(true);
          const verified = await jwtVerify(credential, jwks, {
            issuer: ['https://accounts.google.com', 'accounts.google.com'],
            audience: googleClientId,
            clockTolerance: 60,
          });
          payload = verified.payload;
        } else {
          throw firstErr;
        }
      }
    } catch (verifyErr: any) {
      console.error('[API /api/auth/google] Token verification failed:', {
        code: verifyErr?.code,
        message: verifyErr?.message,
      });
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
