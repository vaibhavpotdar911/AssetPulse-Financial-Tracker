import React from 'react';
import Link from 'next/link';

interface LogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  href?: string;
  className?: string;
}

export function Logo({
  size = 'md',
  showText = true,
  href = '/',
  className = '',
}: LogoProps) {
  const sizeMap = {
    sm: { icon: 28, text: 'text-lg', badge: 'h-7 w-7 rounded-lg' },
    md: { icon: 36, text: 'text-xl', badge: 'h-9 w-9 rounded-xl' },
    lg: { icon: 48, text: 'text-2xl', badge: 'h-12 w-12 rounded-2xl' },
  };

  const current = sizeMap[size];

  const content = (
    <div className={`flex items-center gap-2.5 select-none ${className}`}>
      <div
        className={`relative flex items-center justify-center overflow-hidden bg-slate-950 border border-emerald-500/25 shadow-sm shadow-emerald-500/15 shrink-0 ${current.badge}`}
      >
        <svg
          width={current.icon}
          height={current.icon}
          viewBox="0 0 512 512"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="w-full h-full"
        >
          <defs>
            <linearGradient id="ap-nav-bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#0F172A" />
              <stop offset="100%" stopColor="#06121E" />
            </linearGradient>
            <linearGradient id="ap-nav-emerald" x1="96" y1="384" x2="416" y2="128" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#10B981" />
              <stop offset="55%" stopColor="#34D399" />
              <stop offset="100%" stopColor="#2DD4BF" />
            </linearGradient>
          </defs>
          <rect width="512" height="512" fill="url(#ap-nav-bg)" />
          <path
            d="M256 96L392 148V252C392 336 333 398 256 424C179 398 120 336 120 252V148L256 96Z"
            stroke="url(#ap-nav-emerald)"
            strokeOpacity="0.28"
            strokeWidth="16"
            strokeLinejoin="round"
          />
          <path
            d="M116 284H184L220 212L264 316L312 184L344 252H396"
            stroke="url(#ap-nav-emerald)"
            strokeWidth="30"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="312" cy="184" r="18" fill="#ECFDF5" />
          <circle cx="312" cy="184" r="10" fill="#10B981" />
        </svg>
      </div>
      {showText && (
        <span className={`font-extrabold tracking-tight text-slate-900 dark:text-white ${current.text}`}>
          Asset<span className="text-brand-emerald-600 dark:text-brand-emerald-400">Pulse</span>
        </span>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="inline-flex items-center hover:opacity-90 transition-opacity">
        {content}
      </Link>
    );
  }

  return content;
}
