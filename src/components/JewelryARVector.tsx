import React from 'react';
import { TestPackItem } from '../data/catalog';

interface MetalPalette {
  light: string;
  mid: string;
  dark: string;
  rim: string;
}

const METAL_PALETTES: Record<TestPackItem['finish'], MetalPalette> = {
  'yellow-gold': {
    light: '#F7E5BA',
    mid: '#CCA55E',
    dark: '#7D5C25',
    rim: '#FFF5DA',
  },
  'white-gold': {
    light: '#FFFFFF',
    mid: '#CED4DE',
    dark: '#6D7480',
    rim: '#FFFFFF',
  },
  'rose-gold': {
    light: '#F9DFD4',
    mid: '#D19380',
    dark: '#824B3C',
    rim: '#FFF0EA',
  },
};

interface JewelryARVectorProps {
  styleType: TestPackItem['vectorStyle'];
  finish: TestPackItem['finish'];
  className?: string;
}

/**
 * Procedural vector silhouette — strictly restricted to the AR Studio "Тест-пак" debug mode.
 */
export const JewelryARVector: React.FC<JewelryARVectorProps> = ({
  styleType,
  finish,
  className = 'w-48 h-48',
}) => {
  const p = METAL_PALETTES[finish];
  const uid = `${styleType}-${finish}`;

  return (
    <svg
      viewBox="0 0 260 260"
      className={`select-none pointer-events-none ${className}`}
      style={{ filter: 'drop-shadow(0 12px 18px rgba(0,0,0,0.45))' }}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`metal-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={p.rim} />
          <stop offset="30%" stopColor={p.light} />
          <stop offset="68%" stopColor={p.mid} />
          <stop offset="100%" stopColor={p.dark} />
        </linearGradient>
        <linearGradient id={`metal-h-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={p.dark} />
          <stop offset="25%" stopColor={p.light} />
          <stop offset="50%" stopColor={p.rim} />
          <stop offset="78%" stopColor={p.mid} />
          <stop offset="100%" stopColor={p.dark} />
        </linearGradient>
        <radialGradient id={`diamond-${uid}`} cx="38%" cy="32%" r="68%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="40%" stopColor="#EFF4FA" />
          <stop offset="75%" stopColor="#BFCAD8" />
          <stop offset="100%" stopColor="#7C8798" />
        </radialGradient>
        <linearGradient id={`emerald-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#5BE29A" />
          <stop offset="38%" stopColor="#129954" />
          <stop offset="75%" stopColor="#075B30" />
          <stop offset="100%" stopColor="#033119" />
        </linearGradient>
        <radialGradient id={`pearl-${uid}`} cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#FFFFFF" />
          <stop offset="45%" stopColor="#F4EFE7" />
          <stop offset="80%" stopColor="#D8CFC2" />
          <stop offset="100%" stopColor="#ABA193" />
        </radialGradient>
      </defs>

      {styleType === 'solitaire-oval' && (
        <g>
          <path
            d="M 48 142 C 48 168, 212 168, 212 142 C 212 126, 174 118, 130 118 C 86 118, 48 126, 48 142 Z"
            fill="none"
            stroke={`url(#metal-h-${uid})`}
            strokeWidth="16"
          />
          <ellipse cx="130" cy="126" rx="30" ry="38" fill={`url(#metal-${uid})`} />
          <ellipse cx="130" cy="124" rx="25" ry="33" fill={`url(#diamond-${uid})`} />
          <polygon points="130,93 145,112 130,124 115,112" fill="#FFFFFF" opacity="0.85" />
          <polygon points="130,155 145,136 130,124 115,136" fill="#DCE5F2" opacity="0.7" />
        </g>
      )}

      {styleType === 'emerald-cocktail' && (
        <g>
          <path
            d="M 46 144 C 46 170, 214 170, 214 144 C 214 128, 176 122, 130 122 C 84 122, 46 128, 46 144 Z"
            fill="none"
            stroke={`url(#metal-h-${uid})`}
            strokeWidth="15"
          />
          <polygon points="78,125 100,118 100,144 78,139" fill={`url(#diamond-${uid})`} />
          <polygon points="182,125 160,118 160,144 182,139" fill={`url(#diamond-${uid})`} />
          <polygon
            points="108,92 152,92 162,102 162,158 152,168 108,168 98,158 98,102"
            fill={`url(#emerald-${uid})`}
            stroke={p.mid}
            strokeWidth="2.5"
          />
        </g>
      )}

      {styleType === 'pearl-drops' && (
        <g>
          <ellipse cx="130" cy="56" rx="12" ry="16" fill={`url(#metal-${uid})`} />
          <path
            d="M 130 72 C 146 86, 114 106, 130 128"
            fill="none"
            stroke={`url(#metal-${uid})`}
            strokeWidth="9"
            strokeLinecap="round"
          />
          <circle cx="130" cy="176" r="36" fill={`url(#pearl-${uid})`} />
          <ellipse
            cx="118"
            cy="162"
            rx="10"
            ry="7"
            transform="rotate(-24 118 162)"
            fill="#FFFFFF"
            opacity="0.82"
          />
        </g>
      )}

      {styleType === 'sunburst-medallion' && (
        <g>
          <path
            d="M 24 22 Q 130 164 236 22"
            fill="none"
            stroke={`url(#metal-h-${uid})`}
            strokeWidth="4.2"
            strokeDasharray="4 2.5"
            strokeLinecap="round"
          />
          <circle cx="130" cy="148" r="34" fill={`url(#metal-${uid})`} />
          <polygon
            points="130,118 135,141 158,148 135,155 130,178 125,155 102,148 125,141"
            fill="#FFFFFF"
            opacity="0.85"
          />
          <circle cx="130" cy="148" r="8" fill={`url(#diamond-${uid})`} />
        </g>
      )}

      {styleType === 'pave-cuff' && (
        <g>
          <path
            d="M 30 112 C 30 166, 230 166, 230 112 L 230 146 C 230 198, 30 198, 30 146 Z"
            fill={`url(#metal-h-${uid})`}
          />
          <path
            d="M 40 134 C 40 179, 220 179, 220 134"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="5.5"
            strokeDasharray="1.2 6.8"
            strokeLinecap="round"
          />
        </g>
      )}

      {styleType === 'eternity-band' && (
        <g>
          <path
            d="M 52 136 C 52 166, 208 166, 208 136 C 208 118, 174 110, 130 110 C 86 110, 52 118, 52 136 Z"
            fill="none"
            stroke={`url(#metal-h-${uid})`}
            strokeWidth="18"
          />
          <path
            d="M 60 144 C 82 164, 178 164, 200 144"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="9"
            strokeDasharray="1 13"
            strokeLinecap="round"
          />
        </g>
      )}
    </svg>
  );
};
