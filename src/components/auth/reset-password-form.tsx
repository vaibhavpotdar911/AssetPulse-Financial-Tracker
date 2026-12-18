'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Logo } from '@/components/layout/logo';
import {
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  Loader2,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';

type TokenState = 'validating' | 'invalid' | 'ready' | 'success';

export function ResetPasswordForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [tokenState, setTokenState] = useState<TokenState>(token ? 'validating' : 'invalid');
  const [maskedEmail, setMaskedEmail] = useState('');
  const [invalidReason, setInvalidReason] = useState(
    token ? '' : 'Password reset token is missing from this link.'
  );

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setTokenState('invalid');
      setInvalidReason('Password reset token is missing from this link.');
      return;
    }

    let cancelled = false;
    setTokenState('validating');
    setInvalidReason('');

    fetch(`/api/auth/reset-password?token=${encodeURIComponent(token)}`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.valid) {
          setInvalidReason(
            data.error || 'This password reset link is invalid or has expired.'
          );
          setTokenState('invalid');
          return;
        }
        setMaskedEmail(data.maskedEmail || '');
        setTokenState('ready');
      })
      .catch(() => {
        if (cancelled) return;
        setInvalidReason('Unable to verify your reset link. Please try again.');
        setTokenState('invalid');
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (password.length > 128) {
      setError('Password must not exceed 128 characters.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          password,
          confirmPassword,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Unable to reset password.');
        setSubmitting(false);
        return;
      }

      setTokenState('success');
      setSubmitting(false);
      setTimeout(() => {
        router.push('/login?reset=success');
        router.refresh();
      }, 1500);
    } catch {
      setError('Unable to connect to the authentication server. Please try again.');
      setSubmitting(false);
    }
  };

  const isLengthValid = password.length >= 8;
  const isMatchValid = password.length > 0 && password === confirmPassword;

  if (tokenState === 'validating') {
    return (
      <div className="brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 p-8 shadow-xl shadow-slate-200/40 dark:shadow-none text-center space-y-4">
        <div className="flex justify-center">
          <Logo size="lg" href="/" />
        </div>
        <div className="flex flex-col items-center gap-3 py-4">
          <Loader2 className="h-7 w-7 animate-spin text-brand-emerald-600 dark:text-brand-emerald-400" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Verifying your password reset link...
          </p>
        </div>
      </div>
    );
  }

  if (tokenState === 'invalid') {
    return (
      <div className="brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 p-6 sm:p-8 shadow-xl shadow-slate-200/40 dark:shadow-none text-center space-y-4">
        <div className="flex justify-center">
          <Logo size="lg" href="/" />
        </div>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400">
          <AlertCircle className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Reset Link Invalid or Expired
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
          {invalidReason || 'This password reset link is invalid, expired, or has already been used.'}
        </p>
        <div className="pt-2 space-y-2.5">
          <Link
            href="/forgot-password"
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-brand-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-emerald-700 transition-colors"
          >
            <span>Request a New Reset Link</span>
            <ArrowRight className="h-4 w-4" />
          </Link>
          <Link
            href="/login"
            className="w-full block rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    );
  }

  if (tokenState === 'success') {
    return (
      <div className="brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 p-6 sm:p-8 shadow-xl shadow-slate-200/40 dark:shadow-none text-center space-y-4">
        <div className="flex justify-center">
          <Logo size="lg" href="/" />
        </div>
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 border border-emerald-500/20 text-brand-emerald-600 dark:text-brand-emerald-400">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Password Updated
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          Your password has been changed securely. Redirecting you to sign in...
        </p>
        <Link
          href="/login?reset=success"
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-brand-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-emerald-700 transition-colors"
        >
          <span>Continue to Sign In</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 p-6 sm:p-8 shadow-xl shadow-slate-200/40 dark:shadow-none">
      <div className="text-center">
        <div className="flex justify-center mb-4">
          <Logo size="lg" href="/" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Set a new password
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          Choose a strong password for your AssetPulse account
        </p>
      </div>

      {maskedEmail && (
        <div className="mt-4 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-xs font-medium text-brand-emerald-700 dark:text-brand-emerald-300">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
          <span>Verified account: {maskedEmail}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <AlertCircle className="h-5 w-5 flex-shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
          <span className="leading-snug">{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label
            htmlFor="password"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5"
          >
            New Password
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 dark:text-slate-500">
              <Lock className="h-4 w-4" />
            </div>
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-10 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-brand-emerald-500 focus:outline-none focus:ring-2 focus:ring-brand-emerald-500/20 transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute inset-y-0 right-0 flex items-center pr-3.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 focus:outline-none"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="confirmPassword"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Confirm New Password
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 dark:text-slate-500">
              <Lock className="h-4 w-4" />
            </div>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm your new password"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-brand-emerald-500 focus:outline-none focus:ring-2 focus:ring-brand-emerald-500/20 transition-all"
            />
          </div>
        </div>

        <div className="space-y-1.5 pt-1 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-1.5">
            <CheckCircle2
              className={`h-3.5 w-3.5 ${
                isLengthValid
                  ? 'text-brand-emerald-600 dark:text-brand-emerald-400'
                  : 'text-slate-400 dark:text-slate-600'
              }`}
            />
            <span>Minimum 8 characters</span>
          </div>
          <div className="flex items-center gap-1.5">
            <CheckCircle2
              className={`h-3.5 w-3.5 ${
                isMatchValid
                  ? 'text-brand-emerald-600 dark:text-brand-emerald-400'
                  : 'text-slate-400 dark:text-slate-600'
              }`}
            />
            <span>Passwords match</span>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full mt-2 flex items-center justify-center gap-2 rounded-lg bg-brand-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-emerald-700 dark:bg-brand-emerald-600 dark:hover:bg-brand-emerald-500 focus:outline-none focus:ring-2 focus:ring-brand-emerald-500 focus:ring-offset-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Updating password...</span>
            </>
          ) : (
            <>
              <span>Update Password</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
