'use client';

import React, { useId } from 'react';

/**
 * PulseDeck brand emblem matching the desktop icon & favicon.
 */
export function BrandLogo({ className = 'h-7 w-7' }: { className?: string }) {
  const uid = useId().replace(/:/g, '');
  const idBg = `pd-bg-${uid}`;
  const idRim = `pd-rim-${uid}`;
  const idAuraEmerald = `pd-emerald-${uid}`;
  const idAuraCyan = `pd-cyan-${uid}`;
  const idAuraGold = `pd-gold-${uid}`;
  const idStroke = `pd-stroke-${uid}`;
  const idDock = `pd-dock-${uid}`;
  const idArea = `pd-area-${uid}`;
  const idStar = `pd-star-${uid}`;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={idBg} x1="12" y1="12" x2="244" y2="244" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#151D26" />
          <stop offset="100%" stopColor="#080B10" />
        </linearGradient>
        <linearGradient id={idRim} x1="12" y1="12" x2="244" y2="244" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4B6175" />
          <stop offset="55%" stopColor="#273445" />
          <stop offset="100%" stopColor="#1E293B" />
        </linearGradient>
        <radialGradient
          id={idAuraEmerald}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(116 138) scale(112)"
        >
          <stop offset="0%" stopColor="var(--brand, #10B981)" stopOpacity="0.24" />
          <stop offset="100%" stopColor="var(--brand, #10B981)" stopOpacity="0" />
        </radialGradient>
        <radialGradient
          id={idAuraCyan}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(178 86) scale(92)"
        >
          <stop offset="0%" stopColor="var(--brand-secondary, #06B6D4)" stopOpacity="0.18" />
          <stop offset="100%" stopColor="var(--brand-secondary, #06B6D4)" stopOpacity="0" />
        </radialGradient>
        <radialGradient
          id={idAuraGold}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(198 56) scale(64)"
        >
          <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.2" />
          <stop offset="100%" stopColor="#FBBF24" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={idStroke} x1="44" y1="120" x2="174" y2="120" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--brand, #10B981)" />
          <stop offset="52%" stopColor="var(--brand-secondary, #2DD4BF)" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
        <linearGradient id={idDock} x1="54" y1="202.5" x2="202" y2="202.5" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--brand, #10B981)" />
          <stop offset="52%" stopColor="var(--brand-secondary, #2DD4BF)" />
          <stop offset="100%" stopColor="#38BDF8" />
        </linearGradient>
        <linearGradient id={idArea} x1="109" y1="76" x2="109" y2="185" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--brand-secondary, #2DD4BF)" stopOpacity="0.24" />
          <stop offset="100%" stopColor="var(--brand, #10B981)" stopOpacity="0.02" />
        </linearGradient>
        <radialGradient
          id={idStar}
          cx="0"
          cy="0"
          r="1"
          gradientUnits="userSpaceOnUse"
          gradientTransform="translate(198 56) scale(22)"
        >
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="42%" stopColor="#FEF9C3" />
          <stop offset="100%" stopColor="#F59E0B" />
        </radialGradient>
      </defs>

      <rect x="12" y="12" width="232" height="232" rx="54" fill={`url(#${idBg})`} />
      <rect x="12" y="12" width="232" height="232" rx="54" fill={`url(#${idAuraEmerald})`} />
      <rect x="12" y="12" width="232" height="232" rx="54" fill={`url(#${idAuraCyan})`} />
      <rect x="12" y="12" width="232" height="232" rx="54" fill={`url(#${idAuraGold})`} />

      <circle cx="128" cy="128" r="58" stroke="#94A3B8" strokeOpacity="0.085" strokeWidth="1.2" />
      <circle cx="128" cy="128" r="90" stroke="#94A3B8" strokeOpacity="0.085" strokeWidth="1.2" />

      <path d="M44 132 L72 132 L94 92 L128 160 L174 76 L174 185 L44 185 Z" fill={`url(#${idArea})`} />

      <rect x="54" y="194" width="148" height="17" rx="8.5" fill={`url(#${idDock})`} />
      <rect x="56" y="195.5" width="144" height="4" rx="2" fill="#ECFDF5" fillOpacity="0.28" />

      <path
        d="M44 132 L72 132 L94 92 L128 160 L174 76"
        stroke={`url(#${idStroke})`}
        strokeWidth="21"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M44 132 L72 132 L94 92 L128 160 L174 76"
        stroke="#ECFDF5"
        strokeOpacity="0.32"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <path
        d="M198 34 Q198 56 220 56 Q198 56 198 78 Q198 56 176 56 Q198 56 198 34 Z"
        fill={`url(#${idStar})`}
      />

      <rect
        x="13.2"
        y="13.2"
        width="229.6"
        height="229.6"
        rx="52.8"
        stroke={`url(#${idRim})`}
        strokeWidth="2.4"
      />
    </svg>
  );
}
