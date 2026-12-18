/**
 * AssetPulse - Password Reset Token & Origin Resolution Service (Node Runtime)
 *
 * Implements:
 * - Domain-separated HS256 reset tokens via jose (never interchangeable with session JWTs)
 * - Password-state fingerprint binding (sha256 of current password hash) for strict single-use invalidation
 * - Constant-time fingerprint comparison
 * - Safe public origin resolution (explicit APP_URL preferred, validated host fallback)
 */

import crypto from 'crypto';
import { SignJWT, jwtVerify } from 'jose';

export const PASSWORD_RESET_TTL = '30m';
export const PASSWORD_RESET_TTL_MINUTES = 30;
const PASSWORD_RESET_PURPOSE = 'password-reset';
const NO_PASSWORD_SENTINEL = '__ASSET_PULSE_NO_PASSWORD__';
const SAFE_HOST_REGEX = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/;

export interface PasswordResetTokenPayload {
  userId: string;
  email: string;
  pwdFp: string;
}

/**
 * Derives a domain-separated signing key specifically for password reset tokens.
 * Cannot be forged or confused with session JWTs signed by getJwtSecretKey().
 */
function getPasswordResetSigningKey(): Uint8Array {
  const baseSecret = process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET;
  if (!baseSecret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET or NEXTAUTH_SECRET must be set in production.');
    }
  }
  const effectiveSecret =
    baseSecret || 'assetpulse-super-secret-development-jwt-key-32chars';

  const derived = crypto
    .createHmac('sha256', effectiveSecret)
    .update('assetpulse:password-reset:v1')
    .digest();

  return new Uint8Array(derived);
}

/**
 * Computes a non-reversible fingerprint of the user's current password hash.
 * Any password change immediately invalidates all previously issued reset tokens.
 */
export function computePasswordFingerprint(passwordHash: string | null | undefined): string {
  const material = passwordHash || NO_PASSWORD_SENTINEL;
  return crypto.createHash('sha256').update(material).digest('hex').slice(0, 32);
}

/**
 * Constant-time comparison of two hex fingerprint strings.
 */
export function verifyPasswordFingerprint(
  currentPasswordHash: string | null | undefined,
  tokenFingerprint: string
): boolean {
  if (!tokenFingerprint || typeof tokenFingerprint !== 'string') {
    return false;
  }
  const expected = computePasswordFingerprint(currentPasswordHash);
  const bufA = Buffer.from(expected, 'utf8');
  const bufB = Buffer.from(tokenFingerprint, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Creates a short-lived, single-use, domain-separated password reset JWT.
 */
export async function createPasswordResetToken(params: {
  userId: string;
  email: string;
  passwordHash: string | null | undefined;
}): Promise<string> {
  const key = getPasswordResetSigningKey();
  const normalizedEmail = params.email.trim().toLowerCase();
  const pwdFp = computePasswordFingerprint(params.passwordHash);

  return new SignJWT({
    purpose: PASSWORD_RESET_PURPOSE,
    email: normalizedEmail,
    pwdFp,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(params.userId)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(PASSWORD_RESET_TTL)
    .sign(key);
}

/**
 * Verifies the cryptographic signature, expiration, and claims of a password reset token.
 * Callers must additionally validate `pwdFp` against the user's live DB password hash.
 */
export async function verifyPasswordResetToken(
  token: string
): Promise<PasswordResetTokenPayload | null> {
  if (!token || typeof token !== 'string') {
    return null;
  }

  try {
    const key = getPasswordResetSigningKey();
    const { payload } = await jwtVerify(token.trim(), key, {
      algorithms: ['HS256'],
    });

    if (payload.purpose !== PASSWORD_RESET_PURPOSE) {
      return null;
    }

    const userId = typeof payload.sub === 'string' ? payload.sub.trim() : '';
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    const pwdFp = typeof payload.pwdFp === 'string' ? payload.pwdFp.trim() : '';

    if (!userId || !email || !pwdFp) {
      return null;
    }

    return { userId, email, pwdFp };
  } catch {
    return null;
  }
}

/**
 * Masks an email address for safe UI display (e.g. "vaibhav@example.com" -> "v*****v@example.com").
 */
export function maskEmail(email: string): string {
  const trimmed = email.trim();
  const atIdx = trimmed.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = trimmed.slice(0, atIdx);
  const domain = trimmed.slice(atIdx + 1);
  if (local.length <= 2) {
    return `${local[0]}***@${domain}`;
  }
  return `${local[0]}${'*'.repeat(Math.min(5, local.length - 2))}${local[local.length - 1]}@${domain}`;
}

/**
 * Resolves the public application base URL for password reset links.
 * Prefers explicit APP_URL / NEXT_PUBLIC_APP_URL to prevent Host Header Injection,
 * falling back to strictly validated proxy/request host headers when unset.
 */
export function resolveAppBaseUrl(request: Request): string {
  const configured = (
    process.env.APP_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    ''
  )
    .trim()
    .replace(/^["']|["']$/g, '');

  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const directHost = request.headers.get('host')?.trim();
  const candidateHost = forwardedHost || directHost || '';

  if (candidateHost && SAFE_HOST_REGEX.test(candidateHost)) {
    const forwardedProto = request.headers
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    const proto =
      forwardedProto === 'https' || forwardedProto === 'http'
        ? forwardedProto
        : request.url.toLowerCase().startsWith('https://')
          ? 'https'
          : 'http';
    return `${proto}://${candidateHost}`;
  }

  try {
    return new URL(request.url).origin;
  } catch {
    return 'http://localhost:3000';
  }
}
