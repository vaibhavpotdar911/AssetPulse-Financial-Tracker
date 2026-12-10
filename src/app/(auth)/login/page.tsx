import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { LoginForm } from '@/components/auth/login-form';

export const dynamic = 'force-dynamic';

export default function LoginPage() {
  const enableDemoLogin =
    process.env.ENABLE_DEMO_LOGIN === 'true' ||
    process.env.NEXT_PUBLIC_ENABLE_DEMO_LOGIN === 'true';
  const allowRegistration = process.env.ALLOW_REGISTRATION !== 'false';
  const googleClientId =
    (process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || '').trim() || null;

  return (
    <Suspense
      fallback={
        <div className="brand-glass rounded-2xl p-8 flex items-center justify-center text-slate-400">
          <Loader2 className="h-6 w-6 animate-spin text-brand-emerald-600" />
        </div>
      }
    >
      <LoginForm
        enableDemoLogin={enableDemoLogin}
        allowRegistration={allowRegistration}
        googleClientId={googleClientId}
      />
    </Suspense>
  );
}
