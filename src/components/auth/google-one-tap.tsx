'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

interface GoogleOneTapProps {
  clientId?: string | null;
  callbackUrl?: string;
  onError?: (message: string) => void;
  context?: 'signin' | 'signup';
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (config: any) => void;
          prompt: (momentListener?: (notification: any) => void) => void;
          renderButton: (parent: HTMLElement, options: any) => void;
          disableAutoSelect: () => void;
          cancel: () => void;
        };
      };
    };
  }
}

export function GoogleOneTap({
  clientId,
  callbackUrl = '/dashboard',
  onError,
  context = 'signin',
}: GoogleOneTapProps) {
  const buttonContainerRef = useRef<HTMLDivElement>(null);
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    if (!clientId) return;

    let cancelled = false;

    const handleCredentialResponse = async (response: { credential?: string }) => {
      if (!response?.credential) return;
      setVerifying(true);
      try {
        const res = await fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: response.credential }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          onError?.(data.error || 'Google Sign-In failed.');
          setVerifying(false);
          return;
        }

        // Full navigation ensures fresh server session & zero stale client state
        window.location.assign(callbackUrl);
      } catch {
        onError?.('Unable to verify Google Sign-In. Please try again.');
        setVerifying(false);
      }
    };

    const initGoogleIdentity = () => {
      if (cancelled || !window.google?.accounts?.id) return;

      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: handleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: false,
        context,
        itp_support: true,
        use_fedcm_for_prompt: true,
      });

      if (buttonContainerRef.current) {
        buttonContainerRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(buttonContainerRef.current, {
          theme: 'outline',
          size: 'large',
          type: 'standard',
          shape: 'rectangular',
          text: context === 'signup' ? 'signup_with' : 'continue_with',
          width: 340,
        });
      }

      // Trigger the top-right Google One Tap account selector popup immediately
      window.google.accounts.id.prompt();
    };

    if (window.google?.accounts?.id) {
      initGoogleIdentity();
    } else {
      const existingScript = document.querySelector<HTMLScriptElement>(
        'script[src="https://accounts.google.com/gsi/client"]'
      );

      if (existingScript) {
        existingScript.addEventListener('load', initGoogleIdentity);
        return () => {
          cancelled = true;
          existingScript.removeEventListener('load', initGoogleIdentity);
        };
      }

      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = initGoogleIdentity;
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      try {
        window.google?.accounts?.id?.cancel();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [clientId, callbackUrl, context, onError]);

  if (!clientId) return null;

  return (
    <div className="mb-5 space-y-4">
      {verifying ? (
        <div className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>Signing in with Google...</span>
        </div>
      ) : (
        <div className="flex justify-center">
          <div ref={buttonContainerRef} className="min-h-[40px]" />
        </div>
      )}

      <div className="relative flex items-center">
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
        <span className="shrink mx-3 text-[11px] font-medium uppercase tracking-wider text-slate-400">
          or continue with email
        </span>
        <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
      </div>
    </div>
  );
}
