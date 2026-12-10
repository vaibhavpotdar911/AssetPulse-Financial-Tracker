import React, { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { RegisterForm } from '@/components/auth/register-form';

export const dynamic = 'force-dynamic';

export default function RegisterPage() {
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
      <RegisterForm
        allowRegistration={allowRegistration}
        googleClientId={googleClientId}
      />
    </Suspense>
  );
}
