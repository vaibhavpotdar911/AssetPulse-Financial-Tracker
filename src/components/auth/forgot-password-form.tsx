'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Logo } from '@/components/layout/logo';
import {
  Mail,
  ArrowRight,
  ArrowLeft,
  AlertCircle,
  Loader2,
  MailCheck,
} from 'lucide-react';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: trimmedEmail }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || 'Unable to process password reset request.');
        setLoading(false);
        return;
      }

      setSubmittedEmail(trimmedEmail);
      setSuccessMessage(
        data.message ||
          "If an account exists for that email address, we've sent password reset instructions."
      );
      setLoading(false);
    } catch {
      setError('Unable to connect to the authentication server. Please try again.');
      setLoading(false);
    }
  };

  if (submittedEmail) {
    return (
      <div className="brand-glass rounded-2xl border border-slate-200/80 dark:border-slate-800/80 p-6 sm:p-8 shadow-xl shadow-slate-200/40 dark:shadow-none text-center">
        <div className="flex justify-center mb-4">
          <Logo size="lg" href="/" />
        </div>
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 border border-emerald-500/20 text-brand-emerald-600 dark:text-brand-emerald-400">
          <MailCheck className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Check your inbox
        </h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
          {successMessage}
        </p>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Sent to <span className="font-semibold text-slate-700 dark:text-slate-200">{submittedEmail}</span>. The link expires in 30 minutes and can only be used once.
        </p>

        <div className="mt-6 space-y-2.5">
          <Link
            href="/login"
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-brand-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-emerald-700 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Sign In</span>
          </Link>
          <button
            type="button"
            onClick={() => {
              setSubmittedEmail(null);
              setSuccessMessage('');
              setError('');
            }}
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/80 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            Try a different email address
          </button>
        </div>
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
          Forgot your password?
        </h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          Enter your account email and we&apos;ll send you a secure link to set a new password
        </p>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-5 flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <AlertCircle className="h-5 w-5 flex-shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
          <span className="leading-snug">{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        <div>
          <label
            htmlFor="email"
            className="block text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300 mb-1.5"
          >
            Email Address
          </label>
          <div className="relative">
            <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-slate-400 dark:text-slate-500">
              <Mail className="h-4 w-4" />
            </div>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 py-2.5 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-brand-emerald-500 focus:outline-none focus:ring-2 focus:ring-brand-emerald-500/20 transition-all"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 rounded-lg bg-brand-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-emerald-700 dark:bg-brand-emerald-600 dark:hover:bg-brand-emerald-500 focus:outline-none focus:ring-2 focus:ring-brand-emerald-500 focus:ring-offset-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Sending reset link...</span>
            </>
          ) : (
            <>
              <span>Send Reset Link</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </button>
      </form>

      <div className="mt-5 text-center text-sm text-slate-600 dark:text-slate-400">
        Remember your password?{' '}
        <Link
          href="/login"
          className="font-semibold text-brand-emerald-600 hover:text-brand-emerald-500 dark:text-brand-emerald-400 transition-colors"
        >
          Sign in
        </Link>
      </div>
    </div>
  );
}
