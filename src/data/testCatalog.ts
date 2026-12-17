import { createDefaultArContract } from '../lib/firestoreService';
import {
  CatalogProduct,
  GemstoneType,
  MetalType,
  ProductCategory,
} from '../types/jewelry';

interface MetalPalette {
  light: string;
  mid: string;
  dark: string;
  rim: string;
}

const METAL_PALETTES: Record<MetalType, MetalPalette> = {
  YELLOW_GOLD_585: {
    light: '#FFF3C4',
    mid: '#E5BE67',
    dark: '#946C22',
    rim: '#FBE39E',
  },
  ROSE_GOLD_585: {
    light: '#FFE2D6',
    mid: '#DF9B84',
    dark: '#8C4D3B',
    rim: '#F8C4B2',
  },
  WHITE_GOLD_750: {
    light: '#FFFFFF',
    mid: '#DCE1EB',
    dark: '#7A8396',
    rim: '#EEF2FA',
  },
  SILVER_925: {
    light: '#F8FAFC',
    mid: '#CFD6E0',
    dark: '#6F7785',
    rim: '#E7ECF2',
  },
  PLATINUM_950: {
    light: '#FFFFFF',
    mid: '#D7DDE8',
    dark: '#6B7382',
    rim: '#EAEFF7',
  },
};

interface StonePalette {
  bright: string;
  mid: string;
  deep: string;
  glint: string;
}

const STONE_PALETTES: Record<GemstoneType, StonePalette> = {
  DIAMOND: {
    bright: '#FFFFFF',
    mid: '#E8F2FF',
    deep: '#9EB3CC',
    glint: '#FFFFFF',
  },
  PEARL: {
    bright: '#FFFDF8',
    mid: '#F2E7D5',
    deep: '#B8A68F',
    glint: '#FFFFFF',
  },
  EMERALD: {
    bright: '#7CF2C6',
    mid: '#1EA678',
    deep: '#0B4D38',
    glint: '#D9FFF0',
  },
  SAPPHIRE: {
    bright: '#74A8FF',
    mid: '#1E52C4',
    deep: '#0A205C',
    glint: '#DCEBFF',
  },
  RUBY: {
    bright: '#FF7D9C',
    mid: '#C71E48',
    deep: '#5C091F',
    glint: '#FFDCE5',
  },
  CITRINE: {
    bright: '#FFE585',
    mid: '#E39A1E',
    deep: '#7D4A06',
    glint: '#FFF6CC',
  },
  NONE: {
    bright: '#FFF3C4',
    mid: '#E5BE67',
    dark: '#946C22',
    deep: '#8E6720',
    glint: '#FFFFFF',
  } as StonePalette,
};

type ArtworkShape =
  // Earrings (5)
  | 'earring-pearl-drop'
  | 'earring-pave-hoop'
  | 'earring-emerald-halo'
  | 'earring-solitaire-stud'
  | 'earring-ruby-cascade'
  // Rings (5)
  | 'ring-solitaire-oval'
  | 'ring-emerald-signet'
  | 'ring-eternity-pave'
  | 'ring-rose-halo'
  | 'ring-sapphire-royal'
  // Bracelets (5)
  | 'bracelet-tennis'
  | 'bracelet-cuff-solaris'
  | 'bracelet-curb-chain'
  | 'bracelet-pearl-line'
  | 'bracelet-emerald-clover'
  // Chains (5)
  | 'chain-herringbone'
  | 'chain-figaro'
  | 'chain-singapore'
  | 'chain-paperclip'
  | 'chain-box'
  // Pendants (5)
  | 'pendant-sunburst'
  | 'pendant-pearl-lariat'
  | 'pendant-sapphire-drop'
  | 'pendant-heart-pave'
  | 'pendant-emerald-bar'
  // Brooches (5)
  | 'brooch-sunburst-pearl'
  | 'brooch-dragonfly-pave'
  | 'brooch-rose-bouquet'
  | 'brooch-emerald-leaf'
  | 'brooch-sapphire-bow';

function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    svg.replace(/\s+/g, ' ').trim()
  )}`;
}

function buildDefs(metal: MetalType, stone: GemstoneType): string {
  const m = METAL_PALETTES[metal];
  const s = STONE_PALETTES[stone];
  return `
    <defs>
      <linearGradient id="metalGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${m.light}"/>
        <stop offset="38%" stop-color="${m.mid}"/>
        <stop offset="72%" stop-color="${m.dark}"/>
        <stop offset="100%" stop-color="${m.rim}"/>
      </linearGradient>
      <linearGradient id="metalHoriz" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${m.dark}"/>
        <stop offset="28%" stop-color="${m.light}"/>
        <stop offset="52%" stop-color="${m.mid}"/>
        <stop offset="78%" stop-color="${m.light}"/>
        <stop offset="100%" stop-color="${m.dark}"/>
      </linearGradient>
      <radialGradient id="stoneGrad" cx="35%" cy="30%" r="70%">
        <stop offset="0%" stop-color="${s.glint}"/>
        <stop offset="24%" stop-color="${s.bright}"/>
        <stop offset="68%" stop-color="${s.mid}"/>
        <stop offset="100%" stop-color="${s.deep}"/>
      </radialGradient>
      <radialGradient id="pearlGrad" cx="34%" cy="30%" r="68%">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="32%" stop-color="#FAF4E8"/>
        <stop offset="75%" stop-color="#DFD2BC"/>
        <stop offset="100%" stop-color="#9E8C75"/>
      </radialGradient>
      <radialGradient id="studioBg" cx="50%" cy="44%" r="58%">
        <stop offset="0%" stop-color="#1E1C26"/>
        <stop offset="60%" stop-color="#0E0E13"/>
        <stop offset="100%" stop-color="#070709"/>
      </radialGradient>
      <filter id="softGlow" x="-25%" y="-25%" width="150%" height="150%">
        <feDropShadow dx="0" dy="8" stdDeviation="7" flood-color="#000000" flood-opacity="0.48"/>
      </filter>
    </defs>
  `;
}

function sparkle(cx: number, cy: number, r = 10): string {
  return `<path d="M ${cx} ${cy - r} Q ${cx} ${cy} ${cx + r} ${cy} Q ${cx} ${cy} ${cx} ${cy + r} Q ${cx} ${cy} ${cx - r} ${cy} Q ${cx} ${cy} ${cx} ${cy - r} Z" fill="#FFFFFF" opacity="0.9"/>`;
}

function renderSinglePiece(shape: ArtworkShape): string {
  switch (shape) {
    // ---------- EARRINGS ----------
    case 'earring-pearl-drop':
      return `
        <g filter="url(#softGlow)">
          <circle cx="200" cy="64" r="15" fill="url(#metalGrad)" stroke="#FFF6D6" stroke-width="1.5"/>
          <circle cx="200" cy="64" r="6" fill="url(#stoneGrad)"/>
          <rect x="195" y="79" width="10" height="72" rx="5" fill="url(#metalGrad)"/>
          <circle cx="200" cy="112" r="5" fill="#FFF7D9"/>
          <path d="M 186 156 Q 200 144 214 156 L 208 168 L 192 168 Z" fill="url(#metalGrad)"/>
          <circle cx="200" cy="214" r="52" fill="url(#pearlGrad)" stroke="#F5EAD8" stroke-width="1.2"/>
          <ellipse cx="182" cy="192" rx="14" ry="9" transform="rotate(-25 182 192)" fill="#FFFFFF" opacity="0.72"/>
          ${sparkle(182, 186, 12)}
        </g>
      `;

    case 'earring-pave-hoop':
      return `
        <g filter="url(#softGlow)">
          <circle cx="200" cy="164" r="96" fill="none" stroke="url(#metalGrad)" stroke-width="24"/>
          <circle cx="200" cy="164" r="96" fill="none" stroke="#FFF6EA" stroke-width="3" stroke-dasharray="10 10" opacity="0.9"/>
          <circle cx="200" cy="68" r="10" fill="url(#metalGrad)"/>
          ${Array.from({ length: 12 })
            .map((_, idx) => {
              const ang = ((idx * 24 + 20) * Math.PI) / 180;
              const x = 200 + Math.cos(ang) * 96;
              const y = 164 + Math.sin(ang) * 96;
              return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.8" fill="url(#stoneGrad)"/>`;
            })
            .join('')}
          ${sparkle(268, 102, 13)}
        </g>
      `;

    case 'earring-emerald-halo':
      return `
        <g filter="url(#softGlow)">
          <circle cx="200" cy="68" r="14" fill="url(#metalGrad)"/>
          <circle cx="200" cy="68" r="7" fill="#FFFFFF"/>
          <rect x="196" y="82" width="8" height="36" rx="4" fill="url(#metalGrad)"/>
          <rect x="148" y="118" width="104" height="134" rx="28" fill="url(#metalGrad)" stroke="#FFF3C8" stroke-width="2"/>
          ${Array.from({ length: 16 })
            .map((_, idx) => {
              const t = idx / 16;
              const ang = t * Math.PI * 2;
              const x = 200 + Math.cos(ang) * 44;
              const y = 185 + Math.sin(ang) * 58;
              return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5" fill="#FFFFFF" opacity="0.92"/>`;
            })
            .join('')}
          <rect x="166" y="138" width="68" height="94" rx="14" fill="url(#stoneGrad)" stroke="#C7FFE8" stroke-width="1.8"/>
          <rect x="178" y="152" width="44" height="66" rx="6" fill="none" stroke="#E0FFF3" stroke-width="1.5" opacity="0.7"/>
          ${sparkle(178, 152, 14)}
        </g>
      `;

    case 'earring-solitaire-stud':
      return `
        <g filter="url(#softGlow)">
          <circle cx="200" cy="145" r="56" fill="url(#metalGrad)"/>
          <circle cx="200" cy="145" r="46" fill="url(#stoneGrad)" stroke="#FFFFFF" stroke-width="2"/>
          <polygon points="200,104 234,126 234,164 200,186 166,164 166,126" fill="none" stroke="#FFFFFF" stroke-width="1.6" opacity="0.85"/>
          <circle cx="162" cy="108" r="9" fill="url(#metalGrad)"/>
          <circle cx="238" cy="108" r="9" fill="url(#metalGrad)"/>
          <circle cx="162" cy="182" r="9" fill="url(#metalGrad)"/>
          <circle cx="238" cy="182" r="9" fill="url(#metalGrad)"/>
          ${sparkle(182, 122, 18)}
        </g>
      `;

    case 'earring-ruby-cascade':
      return `
        <g filter="url(#softGlow)">
          <circle cx="200" cy="64" r="14" fill="url(#metalGrad)"/>
          <circle cx="200" cy="64" r="6" fill="#FFFFFF"/>
          <ellipse cx="200" cy="112" rx="14" ry="24" fill="url(#metalGrad)"/>
          <ellipse cx="200" cy="112" rx="8" ry="16" fill="#FFFFFF" opacity="0.9"/>
          <path d="M 200 136 C 244 186 248 242 200 264 C 152 242 156 186 200 136 Z" fill="url(#metalGrad)"/>
          <path d="M 200 150 C 234 190 236 236 200 252 C 164 236 166 190 200 150 Z" fill="url(#stoneGrad)" stroke="#FFD6E2" stroke-width="1.5"/>
          ${sparkle(188, 184, 15)}
        </g>
      `;

    // ---------- RINGS ----------
    case 'ring-solitaire-oval':
      return `
        <g filter="url(#softGlow)">
          <ellipse cx="200" cy="212" rx="120" ry="44" fill="none" stroke="url(#metalHoriz)" stroke-width="26"/>
          <ellipse cx="200" cy="212" rx="120" ry="44" fill="none" stroke="#FFF7DA" stroke-width="2" opacity="0.5"/>
          <ellipse cx="200" cy="176" rx="44" ry="54" fill="url(#metalGrad)"/>
          <ellipse cx="200" cy="174" rx="35" ry="45" fill="url(#stoneGrad)" stroke="#FFFFFF" stroke-width="2"/>
          <polygon points="200,136 226,174 200,212 174,174" fill="none" stroke="#FFFFFF" stroke-width="1.5" opacity="0.75"/>
          ${sparkle(184, 152, 18)}
        </g>
      `;

    case 'ring-emerald-signet':
      return `
        <g filter="url(#softGlow)">
          <ellipse cx="200" cy="216" rx="122" ry="46" fill="none" stroke="url(#metalHoriz)" stroke-width="32"/>
          <rect x="148" y="140" width="104" height="82" rx="16" fill="url(#metalGrad)" stroke="#FFF1C2" stroke-width="2"/>
          <rect x="162" y="152" width="76" height="58" rx="8" fill="url(#stoneGrad)" stroke="#C6FFE8" stroke-width="1.6"/>
          <rect x="174" y="162" width="52" height="38" rx="4" fill="none" stroke="#E8FFF6" stroke-width="1.2" opacity="0.7"/>
          ${sparkle(175, 160, 15)}
        </g>
      `;

    case 'ring-eternity-pave':
      return `
        <g filter="url(#softGlow)">
          <ellipse cx="200" cy="204" rx="122" ry="44" fill="none" stroke="url(#metalHoriz)" stroke-width="30"/>
          ${Array.from({ length: 13 })
            .map((_, idx) => {
              const x = 104 + idx * 16;
              const norm = (x - 200) / 110;
              const y = 216 - Math.sqrt(Math.max(0, 1 - norm * norm)) * 18;
              return `<circle cx="${x}" cy="${y.toFixed(1)}" r="7.5" fill="url(#stoneGrad)" stroke="#FFFFFF" stroke-width="1.2"/>`;
            })
            .join('')}
          ${sparkle(168, 200, 16)}
          ${sparkle(234, 204, 12)}
        </g>
      `;

    case 'ring-rose-halo':
      return `
        <g filter="url(#softGlow)">
          <ellipse cx="200" cy="214" rx="118" ry="42" fill="none" stroke="url(#metalHoriz)" stroke-width="22"/>
          <circle cx="200" cy="176" r="50" fill="url(#metalGrad)" stroke="#FFE8DE" stroke-width="1.8"/>
          ${Array.from({ length: 12 })
            .map((_, idx) => {
              const ang = (idx * 30 * Math.PI) / 180;
              const x = 200 + Math.cos(ang) * 38;
              const y = 176 + Math.sin(ang) * 38;
              return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="#FFFFFF"/>`;
            })
            .join('')}
          <circle cx="200" cy="176" r="28" fill="url(#stoneGrad)" stroke="#FFFFFF" stroke-width="1.8"/>
          ${sparkle(184, 158, 17)}
        </g>
      `;

    case 'ring-sapphire-royal':
      return `
        <g filter="url(#softGlow)">
          <ellipse cx="200" cy="216" rx="120" ry="44" fill="none" stroke="url(#metalHoriz)" stroke-width="24"/>
          <rect x="150" y="138" width="100" height="86" rx="26" fill="url(#metalGrad)"/>
          <rect x="164" y="150" width="72" height="62" rx="18" fill="url(#stoneGrad)" stroke="#D9E8FF" stroke-width="1.8"/>
          <circle cx="136" cy="186" r="10" fill="#FFFFFF" opacity="0.95"/>
          <circle cx="264" cy="186" r="10" fill="#FFFFFF" opacity="0.95"/>
          ${sparkle(182, 162, 16)}
        </g>
      `;

    // ---------- BRACELETS ----------
    case 'bracelet-tennis':
      return `
        <g filter="url(#softGlow)">
          <path d="M 48 192 Q 200 256 352 192" fill="none" stroke="url(#metalHoriz)" stroke-width="28" stroke-linecap="round"/>
          ${Array.from({ length: 14 })
            .map((_, idx) => {
              const t = idx / 13;
              const x = 58 + t * 284;
              const y = 196 + Math.sin(t * Math.PI) * 32;
              return `<rect x="${(x - 8).toFixed(1)}" y="${(y - 8).toFixed(1)}" width="16" height="16" rx="4" fill="url(#stoneGrad)" stroke="#FFFFFF" stroke-width="1.4"/>`;
            })
            .join('')}
          ${sparkle(146, 222, 15)}
          ${sparkle(254, 220, 13)}
        </g>
      `;

    case 'bracelet-cuff-solaris':
      return `
        <g filter="url(#softGlow)">
          <path d="M 52 184 Q 200 264 348 184" fill="none" stroke="url(#metalHoriz)" stroke-width="46" stroke-linecap="round"/>
          <path d="M 68 176 Q 200 248 332 176" fill="none" stroke="#FFF6D6" stroke-width="5" stroke-linecap="round" opacity="0.72"/>
          <path d="M 74 196 Q 200 266 326 196" fill="none" stroke="#7A5516" stroke-width="3" stroke-linecap="round" opacity="0.5"/>
          ${sparkle(178, 206, 16)}
        </g>
      `;

    case 'bracelet-curb-chain':
      return `
        <g filter="url(#softGlow)">
          ${Array.from({ length: 9 })
            .map((_, idx) => {
              const t = idx / 8;
              const x = 60 + t * 280;
              const y = 194 + Math.sin(t * Math.PI) * 32;
              const rot = (t - 0.5) * -28;
              return `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="24" ry="14" transform="rotate(${rot.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)})" fill="none" stroke="url(#metalGrad)" stroke-width="11"/>`;
            })
            .join('')}
          ${sparkle(200, 214, 14)}
        </g>
      `;

    case 'bracelet-pearl-line':
      return `
        <g filter="url(#softGlow)">
          <path d="M 52 192 Q 200 254 348 192" fill="none" stroke="url(#metalHoriz)" stroke-width="8" stroke-linecap="round"/>
          ${Array.from({ length: 7 })
            .map((_, idx) => {
              const t = idx / 6;
              const x = 68 + t * 264;
              const y = 196 + Math.sin(t * Math.PI) * 28;
              return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="18" fill="url(#pearlGrad)" stroke="#F6EBDC" stroke-width="1.2"/>`;
            })
            .join('')}
          ${sparkle(194, 214, 14)}
        </g>
      `;

    case 'bracelet-emerald-clover':
      return `
        <g filter="url(#softGlow)">
          <path d="M 52 192 Q 200 256 348 192" fill="none" stroke="url(#metalHoriz)" stroke-width="7" stroke-linecap="round"/>
          ${[0.14, 0.38, 0.62, 0.86]
            .map((t) => {
              const x = 54 + t * 292;
              const y = 196 + Math.sin(t * Math.PI) * 30;
              return `
                <g transform="translate(${x.toFixed(1)}, ${y.toFixed(1)})">
                  <circle cx="0" cy="-10" r="10" fill="url(#stoneGrad)" stroke="url(#metalGrad)" stroke-width="3.5"/>
                  <circle cx="0" cy="10" r="10" fill="url(#stoneGrad)" stroke="url(#metalGrad)" stroke-width="3.5"/>
                  <circle cx="-10" cy="0" r="10" fill="url(#stoneGrad)" stroke="url(#metalGrad)" stroke-width="3.5"/>
                  <circle cx="10" cy="0" r="10" fill="url(#stoneGrad)" stroke="url(#metalGrad)" stroke-width="3.5"/>
                  <circle cx="0" cy="0" r="4.5" fill="url(#metalGrad)"/>
                </g>
              `;
            })
            .join('')}
          ${sparkle(164, 216, 13)}
        </g>
      `;

    // ---------- CHAINS ----------
    case 'chain-herringbone':
      return `
        <g filter="url(#softGlow)">
          <path d="M 46 82 Q 200 320 354 82" fill="none" stroke="url(#metalHoriz)" stroke-width="24" stroke-linecap="round"/>
          <path d="M 54 82 Q 200 308 346 82" fill="none" stroke="#FFF7D9" stroke-width="4" stroke-linecap="round" opacity="0.72"/>
          ${sparkle(200, 196, 16)}
        </g>
      `;

    case 'chain-figaro':
      return `
        <g filter="url(#softGlow)">
          <path d="M 52 78 Q 200 326 348 78" fill="none" stroke="url(#metalHoriz)" stroke-width="15" stroke-dasharray="22 8 9 7 9 7" stroke-linecap="round"/>
          <path d="M 52 78 Q 200 326 348 78" fill="none" stroke="#FFF4CC" stroke-width="3" stroke-dasharray="22 8 9 7 9 7" stroke-linecap="round" opacity="0.65"/>
          ${sparkle(206, 200, 14)}
        </g>
      `;

    case 'chain-singapore':
      return `
        <g filter="url(#softGlow)">
          <path d="M 54 78 Q 200 324 346 78" fill="none" stroke="url(#metalHoriz)" stroke-width="12" stroke-linecap="round"/>
          <path d="M 54 78 Q 200 324 346 78" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-dasharray="6 10" stroke-linecap="round" opacity="0.9"/>
          ${sparkle(164, 184, 15)}
          ${sparkle(242, 182, 12)}
        </g>
      `;

    case 'chain-paperclip':
      return `
        <g filter="url(#softGlow)">
          <path d="M 52 78 Q 200 330 348 78" fill="none" stroke="url(#metalHoriz)" stroke-width="16" stroke-dasharray="26 12" stroke-linecap="round"/>
          <path d="M 52 78 Q 200 330 348 78" fill="none" stroke="#09080B" stroke-width="4" stroke-dasharray="14 24" stroke-linecap="round" opacity="0.35"/>
          ${sparkle(198, 204, 14)}
        </g>
      `;

    case 'chain-box':
      return `
        <g filter="url(#softGlow)">
          <path d="M 56 80 Q 200 320 344 80" fill="none" stroke="url(#metalHoriz)" stroke-width="10" stroke-linecap="round"/>
          <path d="M 56 80 Q 200 320 344 80" fill="none" stroke="#FFF6D6" stroke-width="4" stroke-dasharray="4 6" opacity="0.8"/>
          ${sparkle(200, 198, 13)}
        </g>
      `;

    // ---------- PENDANTS ----------
    case 'pendant-sunburst':
      return `
        <g filter="url(#softGlow)">
          <path d="M 56 68 Q 200 264 344 68" fill="none" stroke="url(#metalHoriz)" stroke-width="6.5" stroke-linecap="round"/>
          <rect x="193" y="162" width="14" height="24" rx="7" fill="url(#metalGrad)"/>
          <circle cx="200" cy="236" r="54" fill="url(#metalGrad)" stroke="#FFF6D6" stroke-width="2.2"/>
          <circle cx="200" cy="236" r="42" fill="none" stroke="#9B7222" stroke-width="1.5" stroke-dasharray="4 6"/>
          ${Array.from({ length: 12 })
            .map((_, idx) => {
              const ang = (idx * 30 * Math.PI) / 180;
              const x1 = 200 + Math.cos(ang) * 14;
              const y1 = 236 + Math.sin(ang) * 14;
              const x2 = 200 + Math.cos(ang) * 34;
              const y2 = 236 + Math.sin(ang) * 34;
              return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#FFF7DC" stroke-width="2" stroke-linecap="round"/>`;
            })
            .join('')}
          <circle cx="200" cy="236" r="10" fill="url(#stoneGrad)"/>
          ${sparkle(184, 214, 15)}
        </g>
      `;

    case 'pendant-pearl-lariat':
      return `
        <g filter="url(#softGlow)">
          <path d="M 56 66 Q 200 252 344 66" fill="none" stroke="url(#metalHoriz)" stroke-width="6" stroke-linecap="round"/>
          <circle cx="200" cy="166" r="10" fill="url(#metalGrad)"/>
          <rect x="197" y="174" width="6" height="66" rx="3" fill="url(#metalGrad)"/>
          <circle cx="200" cy="264" r="34" fill="url(#pearlGrad)" stroke="#F6EBD8" stroke-width="1.4"/>
          ${sparkle(188, 250, 14)}
        </g>
      `;

    case 'pendant-sapphire-drop':
      return `
        <g filter="url(#softGlow)">
          <path d="M 56 68 Q 200 258 344 68" fill="none" stroke="url(#metalHoriz)" stroke-width="6" stroke-linecap="round"/>
          <circle cx="200" cy="170" r="11" fill="url(#metalGrad)"/>
          <circle cx="200" cy="170" r="6" fill="#FFFFFF"/>
          <path d="M 200 182 C 242 224 246 276 200 296 C 154 276 158 224 200 182 Z" fill="url(#metalGrad)"/>
          <path d="M 200 194 C 232 228 234 270 200 284 C 166 270 168 228 200 194 Z" fill="url(#stoneGrad)" stroke="#DCEBFF" stroke-width="1.6"/>
          ${sparkle(188, 224, 15)}
        </g>
      `;

    case 'pendant-heart-pave':
      return `
        <g filter="url(#softGlow)">
          <path d="M 56 68 Q 200 258 344 68" fill="none" stroke="url(#metalHoriz)" stroke-width="6" stroke-linecap="round"/>
          <path d="M 200 288 C 148 250 132 214 148 190 C 162 170 188 176 200 196 C 212 176 238 170 252 190 C 268 214 252 250 200 288 Z" fill="none" stroke="url(#metalGrad)" stroke-width="18" stroke-linejoin="round"/>
          <path d="M 200 288 C 148 250 132 214 148 190 C 162 170 188 176 200 196 C 212 176 238 170 252 190 C 268 214 252 250 200 288 Z" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-dasharray="3 11" stroke-linecap="round"/>
          ${sparkle(164, 194, 15)}
        </g>
      `;

    case 'pendant-emerald-bar':
      return `
        <g filter="url(#softGlow)">
          <path d="M 56 68 Q 200 256 344 68" fill="none" stroke="url(#metalHoriz)" stroke-width="6" stroke-linecap="round"/>
          <rect x="195" y="160" width="10" height="22" rx="5" fill="url(#metalGrad)"/>
          <rect x="174" y="182" width="52" height="106" rx="12" fill="url(#metalGrad)" stroke="#FFF3C6" stroke-width="2"/>
          <rect x="184" y="194" width="32" height="82" rx="6" fill="url(#stoneGrad)" stroke="#C8FFE9" stroke-width="1.5"/>
          <line x1="194" y1="204" x2="194" y2="266" stroke="#E8FFF6" stroke-width="2" opacity="0.7"/>
          ${sparkle(188, 204, 15)}
        </g>
      `;

    // ---------- BROOCHES ----------
    case 'brooch-sunburst-pearl':
      return `
        <g filter="url(#softGlow)">
          ${Array.from({ length: 16 })
            .map((_, idx) => {
              const ang = (idx * 22.5 * Math.PI) / 180;
              const len = idx % 2 === 0 ? 116 : 84;
              const x2 = 200 + Math.cos(ang) * len;
              const y2 = 200 + Math.sin(ang) * len;
              return `<line x1="200" y1="200" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="url(#metalGrad)" stroke-width="${idx % 2 === 0 ? 9 : 5}" stroke-linecap="round"/>`;
            })
            .join('')}
          ${Array.from({ length: 8 })
            .map((_, idx) => {
              const ang = (idx * 45 * Math.PI) / 180;
              const x = 200 + Math.cos(ang) * 76;
              const y = 200 + Math.sin(ang) * 76;
              return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="6" fill="#FFFFFF" opacity="0.92"/>`;
            })
            .join('')}
          <circle cx="200" cy="200" r="44" fill="url(#metalGrad)" stroke="#FFF5D4" stroke-width="2"/>
          <circle cx="200" cy="200" r="34" fill="url(#pearlGrad)" stroke="#F6EBD8" stroke-width="1.4"/>
          ${sparkle(186, 184, 16)}
        </g>
      `;

    case 'brooch-dragonfly-pave':
      return `
        <g filter="url(#softGlow)">
          <ellipse cx="130" cy="166" rx="76" ry="26" transform="rotate(-18 130 166)" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="2"/>
          <ellipse cx="270" cy="166" rx="76" ry="26" transform="rotate(18 270 166)" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="2"/>
          <ellipse cx="144" cy="216" rx="58" ry="18" transform="rotate(16 144 216)" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="1.8"/>
          <ellipse cx="256" cy="216" rx="58" ry="18" transform="rotate(-16 256 216)" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="1.8"/>
          <ellipse cx="130" cy="166" rx="56" ry="13" transform="rotate(-18 130 166)" fill="url(#stoneGrad)" opacity="0.85"/>
          <ellipse cx="270" cy="166" rx="56" ry="13" transform="rotate(18 270 166)" fill="url(#stoneGrad)" opacity="0.85"/>
          <rect x="191" y="122" width="18" height="168" rx="9" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="1.5"/>
          <circle cx="200" cy="126" r="14" fill="url(#stoneGrad)" stroke="#FFFFFF" stroke-width="1.5"/>
          ${sparkle(140, 152, 15)}
          ${sparkle(262, 156, 13)}
        </g>
      `;

    case 'brooch-rose-bouquet':
      return `
        <g filter="url(#softGlow)">
          <path d="M 176 296 Q 200 220 224 134" fill="none" stroke="url(#metalGrad)" stroke-width="10" stroke-linecap="round"/>
          <path d="M 192 248 Q 142 224 132 184 Q 170 190 194 230 Z" fill="url(#metalGrad)"/>
          <path d="M 204 236 Q 254 216 266 176 Q 228 182 204 220 Z" fill="url(#metalGrad)"/>
          <circle cx="200" cy="144" r="36" fill="url(#metalGrad)" stroke="#FFE4DA" stroke-width="2"/>
          <circle cx="200" cy="144" r="24" fill="url(#stoneGrad)" stroke="#FFD5E0" stroke-width="1.6"/>
          <circle cx="164" cy="176" r="22" fill="url(#metalGrad)"/>
          <circle cx="164" cy="176" r="14" fill="url(#stoneGrad)"/>
          <circle cx="238" cy="172" r="20" fill="url(#metalGrad)"/>
          <circle cx="238" cy="172" r="12" fill="url(#stoneGrad)"/>
          ${sparkle(190, 132, 15)}
        </g>
      `;

    case 'brooch-emerald-leaf':
      return `
        <g filter="url(#softGlow)">
          <path d="M 124 278 C 122 178 188 112 284 114 C 282 214 216 280 124 278 Z" fill="url(#metalGrad)" stroke="#FFF5D0" stroke-width="2.2"/>
          <path d="M 148 254 C 150 184 198 136 262 138 C 260 206 212 254 148 254 Z" fill="url(#stoneGrad)" stroke="#C7FFE8" stroke-width="1.8"/>
          <line x1="120" y1="282" x2="274" y2="124" stroke="url(#metalGrad)" stroke-width="8" stroke-linecap="round"/>
          <line x1="176" y1="226" x2="174" y2="176" stroke="#FFF4CE" stroke-width="3" stroke-linecap="round"/>
          <line x1="214" y1="188" x2="212" y2="148" stroke="#FFF4CE" stroke-width="3" stroke-linecap="round"/>
          ${sparkle(224, 156, 16)}
        </g>
      `;

    case 'brooch-sapphire-bow':
      return `
        <g filter="url(#softGlow)">
          <path d="M 200 194 C 148 130 88 144 96 198 C 102 240 156 238 200 202 Z" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="2"/>
          <path d="M 200 194 C 252 130 312 144 304 198 C 298 240 244 238 200 202 Z" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="2"/>
          <path d="M 192 212 L 144 294 L 174 282 L 200 222 Z" fill="url(#metalGrad)"/>
          <path d="M 208 212 L 256 294 L 226 282 L 200 222 Z" fill="url(#metalGrad)"/>
          <rect x="174" y="170" width="52" height="52" rx="14" fill="url(#metalGrad)" stroke="#FFFFFF" stroke-width="2"/>
          <rect x="183" y="179" width="34" height="34" rx="9" fill="url(#stoneGrad)" stroke="#DCEBFF" stroke-width="1.6"/>
          ${sparkle(184, 180, 16)}
        </g>
      `;
  }
}

function buildJewelryArtwork(
  shape: ArtworkShape,
  category: ProductCategory,
  metal: MetalType,
  stone: GemstoneType
): { photoUrl: string; arLayerUrl: string } {
  const defs = buildDefs(metal, stone);
  const singleMarkup = renderSinglePiece(shape);

  // Transparent AR layer (always single wearable piece, true alpha channel)
  const arSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
      ${defs}
      ${singleMarkup}
    </svg>
  `;

  // Dark velvet studio boutique thumbnail (pair for earrings, centered spotlight for all others)
  const cardBody =
    category === 'EARRINGS'
      ? `
        <g transform="translate(-56, 36) scale(0.84)">${singleMarkup}</g>
        <g transform="translate(116, 36) scale(0.84)">${singleMarkup}</g>
      `
      : `<g transform="translate(16, 12) scale(0.92)">${singleMarkup}</g>`;

  const photoSvg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
      ${defs}
      <rect width="400" height="400" fill="url(#studioBg)"/>
      <ellipse cx="200" cy="336" rx="115" ry="20" fill="#000000" opacity="0.55"/>
      ${cardBody}
    </svg>
  `;

  return {
    photoUrl: svgToDataUri(photoSvg),
    arLayerUrl: svgToDataUri(arSvg),
  };
}

interface TestSeedSpec {
  id: string;
  name: string;
  collection: string;
  category: ProductCategory;
  shape: ArtworkShape;
  priceUah: number;
  oldPriceUah?: number;
  defaultMetal: MetalType;
  gemstone: GemstoneType;
  weightGrams: number;
  sizes: string[];
  lengthCm: number;
  widthMm: number;
  heightMm: number;
  description: string;
  silhouette: string;
  newArrival?: boolean;
  bestseller?: boolean;
  rating: number;
  reviewsCount: number;
  stockCount: number;
  groupId: string;
}

const TEST_SPECS: TestSeedSpec[] = [
  // ==================== 5 EARRINGS (Серьги) ====================
  {
    id: 'test_earring_pearl_drop',
    name: 'Серьги Xuping Pearl Drop',
    collection: 'Xuping 18K',
    category: 'EARRINGS',
    shape: 'earring-pearl-drop',
    priceUah: 420,
    oldPriceUah: 540,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'PEARL',
    weightGrams: 3.4,
    sizes: ['One Size'],
    lengthCm: 3.2,
    widthMm: 12,
    heightMm: 32,
    description:
      'Изящные серьги-подвески с натуралистичной жемчужиной и стойкой позолотой 18K.',
    silhouette: 'Подвески',
    bestseller: true,
    rating: 4.9,
    reviewsCount: 48,
    stockCount: 12,
    groupId: 'group_earrings',
  },
  {
    id: 'test_earring_pave_hoop',
    name: 'Конго Xuping Pavé',
    collection: 'Xuping Rose',
    category: 'EARRINGS',
    shape: 'earring-pave-hoop',
    priceUah: 380,
    defaultMetal: 'ROSE_GOLD_585',
    gemstone: 'DIAMOND',
    weightGrams: 4.1,
    sizes: ['22 мм'],
    lengthCm: 2.2,
    widthMm: 22,
    heightMm: 22,
    description:
      'Классические серьги-конго в розовом золоте с дорожкой сияющих кристаллов паве.',
    silhouette: 'Конго',
    bestseller: true,
    rating: 4.8,
    reviewsCount: 34,
    stockCount: 15,
    groupId: 'group_earrings',
  },
  {
    id: 'test_earring_emerald_halo',
    name: 'Серьги Xuping Emerald Halo',
    collection: 'Xuping Atelier',
    category: 'EARRINGS',
    shape: 'earring-emerald-halo',
    priceUah: 690,
    oldPriceUah: 820,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'EMERALD',
    weightGrams: 4.8,
    sizes: ['One Size'],
    lengthCm: 2.8,
    widthMm: 14,
    heightMm: 28,
    description:
      'Вечерние серьги с глубоким изумрудным кристаллом в ореоле сияющих фианитов.',
    silhouette: 'Ореол',
    newArrival: true,
    rating: 5.0,
    reviewsCount: 27,
    stockCount: 8,
    groupId: 'group_earrings',
  },
  {
    id: 'test_earring_solitaire_stud',
    name: 'Пусеты Xuping Solitaire',
    collection: 'Xuping Rhodium',
    category: 'EARRINGS',
    shape: 'earring-solitaire-stud',
    priceUah: 260,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'DIAMOND',
    weightGrams: 1.9,
    sizes: ['6 мм'],
    lengthCm: 0.8,
    widthMm: 8,
    heightMm: 8,
    description:
      'Лаконичные гвоздики с родиевым покрытием и крупной огранкой солитер на каждый день.',
    silhouette: 'Пусеты',
    bestseller: true,
    rating: 4.8,
    reviewsCount: 61,
    stockCount: 20,
    groupId: 'group_earrings',
  },
  {
    id: 'test_earring_ruby_cascade',
    name: 'Серьги Xuping Ruby Cascade',
    collection: 'Xuping Evening',
    category: 'EARRINGS',
    shape: 'earring-ruby-cascade',
    priceUah: 590,
    defaultMetal: 'ROSE_GOLD_585',
    gemstone: 'RUBY',
    weightGrams: 4.5,
    sizes: ['One Size'],
    lengthCm: 3.6,
    widthMm: 13,
    heightMm: 36,
    description:
      'Каплевидные серьги с насыщенным рубиновым блеском и плавной посадкой.',
    silhouette: 'Капли',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 19,
    stockCount: 9,
    groupId: 'group_earrings',
  },

  // ==================== 5 RINGS (Кольца) ====================
  {
    id: 'test_ring_solitaire_oval',
    name: 'Кольцо Xuping Solitaire Oval',
    collection: 'Xuping 18K',
    category: 'RINGS',
    shape: 'ring-solitaire-oval',
    priceUah: 390,
    oldPriceUah: 490,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'DIAMOND',
    weightGrams: 2.8,
    sizes: ['16', '16.5', '17', '17.5', '18'],
    lengthCm: 0,
    widthMm: 18,
    heightMm: 10,
    description:
      'Элегантный солитер с овальным кристаллом бриллиантовой огранки в позолоте 18K.',
    silhouette: 'Солитер',
    bestseller: true,
    rating: 4.9,
    reviewsCount: 52,
    stockCount: 14,
    groupId: 'group_rings',
  },
  {
    id: 'test_ring_emerald_signet',
    name: 'Кольцо Xuping Emerald Signet',
    collection: 'Xuping Atelier',
    category: 'RINGS',
    shape: 'ring-emerald-signet',
    priceUah: 540,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'EMERALD',
    weightGrams: 5.2,
    sizes: ['16.5', '17', '18', '19'],
    lengthCm: 0,
    widthMm: 19,
    heightMm: 12,
    description:
      'Акцентное кольцо-печатка с прямоугольным изумрудным камнем и зеркальной полировкой.',
    silhouette: 'Печатка',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 22,
    stockCount: 7,
    groupId: 'group_rings',
  },
  {
    id: 'test_ring_eternity_pave',
    name: 'Кольцо Xuping Eternity Pavé',
    collection: 'Xuping Rhodium',
    category: 'RINGS',
    shape: 'ring-eternity-pave',
    priceUah: 320,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'DIAMOND',
    weightGrams: 2.3,
    sizes: ['15.5', '16', '16.5', '17', '17.5'],
    lengthCm: 0,
    widthMm: 18,
    heightMm: 4,
    description:
      'Тонкая дорожка вечности в холодном родии, идеальна соло и в многослойных сетах.',
    silhouette: 'Дорожка',
    bestseller: true,
    rating: 4.8,
    reviewsCount: 41,
    stockCount: 18,
    groupId: 'group_rings',
  },
  {
    id: 'test_ring_rose_halo',
    name: 'Кольцо Xuping Rose Halo',
    collection: 'Xuping Rose',
    category: 'RINGS',
    shape: 'ring-rose-halo',
    priceUah: 460,
    oldPriceUah: 560,
    defaultMetal: 'ROSE_GOLD_585',
    gemstone: 'DIAMOND',
    weightGrams: 3.3,
    sizes: ['16', '17', '17.5', '18'],
    lengthCm: 0,
    widthMm: 18,
    heightMm: 11,
    description:
      'Нежное кольцо в розовом золоте с центральным камнем и сияющим контуром паве.',
    silhouette: 'Ореол',
    rating: 4.9,
    reviewsCount: 31,
    stockCount: 11,
    groupId: 'group_rings',
  },
  {
    id: 'test_ring_sapphire_royal',
    name: 'Кольцо Xuping Sapphire Royal',
    collection: 'Xuping Royal',
    category: 'RINGS',
    shape: 'ring-sapphire-royal',
    priceUah: 610,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'SAPPHIRE',
    weightGrams: 3.9,
    sizes: ['16', '16.5', '17', '18'],
    lengthCm: 0,
    widthMm: 19,
    heightMm: 12,
    description:
      'Королевский сапфировый оттенок в огранке кушон с боковыми кристаллами.',
    silhouette: 'Коктейльное',
    newArrival: true,
    rating: 5.0,
    reviewsCount: 16,
    stockCount: 6,
    groupId: 'group_rings',
  },

  // ==================== 5 BRACELETS (Браслеты) ====================
  {
    id: 'test_bracelet_tennis',
    name: 'Браслет Xuping Tennis Diamond',
    collection: 'Xuping Rhodium',
    category: 'BRACELETS',
    shape: 'bracelet-tennis',
    priceUah: 740,
    oldPriceUah: 890,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'DIAMOND',
    weightGrams: 9.4,
    sizes: ['17 см', '18 см', '19 см'],
    lengthCm: 18,
    widthMm: 62,
    heightMm: 6,
    description:
      'Культовый теннисный браслет с непрерывной линией сияющих кристаллов в родии.',
    silhouette: 'Теннисный',
    bestseller: true,
    rating: 5.0,
    reviewsCount: 44,
    stockCount: 10,
    groupId: 'group_bracelets',
  },
  {
    id: 'test_bracelet_cuff_solaris',
    name: 'Браслет-кафф Xuping Solaris',
    collection: 'Xuping 18K',
    category: 'BRACELETS',
    shape: 'bracelet-cuff-solaris',
    priceUah: 640,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'NONE',
    weightGrams: 14.2,
    sizes: ['S/M', 'M/L'],
    lengthCm: 17,
    widthMm: 64,
    heightMm: 14,
    description:
      'Скульптурный жёсткий кафф с гладким зеркальным блеском 18-каратной позолоты.',
    silhouette: 'Кафф',
    bestseller: true,
    rating: 4.9,
    reviewsCount: 29,
    stockCount: 9,
    groupId: 'group_bracelets',
  },
  {
    id: 'test_bracelet_curb_chain',
    name: 'Браслет-цепь Xuping Curb 18K',
    collection: 'Xuping 18K',
    category: 'BRACELETS',
    shape: 'bracelet-curb-chain',
    priceUah: 520,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'NONE',
    weightGrams: 11.8,
    sizes: ['18 см', '19 см', '20 см'],
    lengthCm: 19,
    widthMm: 62,
    heightMm: 9,
    description:
      'Выразительное панцирное плетение с надёжной застёжкой и мягким золотым отблеском.',
    silhouette: 'Цепь',
    rating: 4.8,
    reviewsCount: 37,
    stockCount: 13,
    groupId: 'group_bracelets',
  },
  {
    id: 'test_bracelet_pearl_line',
    name: 'Браслет Xuping Pearl Line',
    collection: 'Xuping Rose',
    category: 'BRACELETS',
    shape: 'bracelet-pearl-line',
    priceUah: 480,
    defaultMetal: 'ROSE_GOLD_585',
    gemstone: 'PEARL',
    weightGrams: 6.1,
    sizes: ['16.5 см', '17.5 см', '18.5 см'],
    lengthCm: 17.5,
    widthMm: 60,
    heightMm: 8,
    description:
      'Утончённый браслет в розовом золоте с идеально подобранными жемчужинами.',
    silhouette: 'Жемчужный',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 21,
    stockCount: 11,
    groupId: 'group_bracelets',
  },
  {
    id: 'test_bracelet_emerald_clover',
    name: 'Браслет Xuping Emerald Clover',
    collection: 'Xuping Atelier',
    category: 'BRACELETS',
    shape: 'bracelet-emerald-clover',
    priceUah: 580,
    oldPriceUah: 690,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'EMERALD',
    weightGrams: 7.5,
    sizes: ['17 см', '18 см', '19 см'],
    lengthCm: 18,
    widthMm: 62,
    heightMm: 11,
    description:
      'Изысканный браслет с мотивами четырёхлистника в изумрудном и золотом исполнении.',
    silhouette: 'Клевер',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 25,
    stockCount: 8,
    groupId: 'group_bracelets',
  },

  // ==================== 5 CHAINS (Цепочки) ====================
  {
    id: 'test_chain_herringbone',
    name: 'Цепочка Xuping Herringbone 18K',
    collection: 'Xuping 18K',
    category: 'CHAINS',
    shape: 'chain-herringbone',
    priceUah: 650,
    oldPriceUah: 780,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'NONE',
    weightGrams: 12.6,
    sizes: ['40 см', '45 см', '50 см'],
    lengthCm: 45,
    widthMm: 5,
    heightMm: 450,
    description:
      'Плоская цепь снейк «жидкое золото», идеально повторяющая линию ключиц.',
    silhouette: 'Снейк',
    bestseller: true,
    rating: 5.0,
    reviewsCount: 58,
    stockCount: 14,
    groupId: 'group_chains',
  },
  {
    id: 'test_chain_figaro',
    name: 'Цепочка Xuping Figaro Classic',
    collection: 'Xuping 18K',
    category: 'CHAINS',
    shape: 'chain-figaro',
    priceUah: 490,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'NONE',
    weightGrams: 8.9,
    sizes: ['45 см', '50 см', '55 см'],
    lengthCm: 50,
    widthMm: 4,
    heightMm: 500,
    description:
      'Итальянское плетение Фигаро с чередованием удлинённых и классических звеньев.',
    silhouette: 'Фигаро',
    rating: 4.8,
    reviewsCount: 33,
    stockCount: 16,
    groupId: 'group_chains',
  },
  {
    id: 'test_chain_singapore',
    name: 'Цепочка Xuping Singapore Rhodium',
    collection: 'Xuping Rhodium',
    category: 'CHAINS',
    shape: 'chain-singapore',
    priceUah: 420,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'NONE',
    weightGrams: 5.4,
    sizes: ['42 см', '45 см', '50 см'],
    lengthCm: 45,
    widthMm: 2.5,
    heightMm: 450,
    description:
      'Скрученное плетение Сингапур с искристой игрой света при каждом движении.',
    silhouette: 'Сингапур',
    bestseller: true,
    rating: 4.9,
    reviewsCount: 40,
    stockCount: 19,
    groupId: 'group_chains',
  },
  {
    id: 'test_chain_paperclip',
    name: 'Цепочка Xuping Paperclip Rose',
    collection: 'Xuping Rose',
    category: 'CHAINS',
    shape: 'chain-paperclip',
    priceUah: 560,
    defaultMetal: 'ROSE_GOLD_585',
    gemstone: 'NONE',
    weightGrams: 9.8,
    sizes: ['45 см', '50 см'],
    lengthCm: 45,
    widthMm: 4.5,
    heightMm: 450,
    description:
      'Современные вытянутые звенья в тёплом оттенке розового золота для акцентных образов.',
    silhouette: 'Скрепка',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 24,
    stockCount: 11,
    groupId: 'group_chains',
  },
  {
    id: 'test_chain_box',
    name: 'Цепочка Xuping Box Minimal',
    collection: 'Xuping 18K',
    category: 'CHAINS',
    shape: 'chain-box',
    priceUah: 360,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'NONE',
    weightGrams: 4.2,
    sizes: ['40 см', '45 см', '50 см'],
    lengthCm: 45,
    widthMm: 1.8,
    heightMm: 450,
    description:
      'Тонкая венецианская цепочка с геометричными гранями — идеальная база под кулон.',
    silhouette: 'Венецианская',
    rating: 4.8,
    reviewsCount: 28,
    stockCount: 22,
    groupId: 'group_chains',
  },

  // ==================== 5 PENDANTS (Кулоны) ====================
  {
    id: 'test_pendant_sunburst',
    name: 'Кулон Xuping Sunburst Medallion',
    collection: 'Xuping 18K',
    category: 'PENDANTS',
    shape: 'pendant-sunburst',
    priceUah: 470,
    oldPriceUah: 580,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'DIAMOND',
    weightGrams: 4.9,
    sizes: ['45 см'],
    lengthCm: 45,
    widthMm: 22,
    heightMm: 28,
    description:
      'Медальон с солнечной гравировкой и сверкающим центральным кристаллом на тонкой цепочке.',
    silhouette: 'Медальон',
    bestseller: true,
    rating: 5.0,
    reviewsCount: 46,
    stockCount: 12,
    groupId: 'group_pendants',
  },
  {
    id: 'test_pendant_pearl_lariat',
    name: 'Кулон Xuping Pearl Lariat',
    collection: 'Xuping 18K',
    category: 'PENDANTS',
    shape: 'pendant-pearl-lariat',
    priceUah: 430,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'PEARL',
    weightGrams: 3.6,
    sizes: ['45 см'],
    lengthCm: 45,
    widthMm: 12,
    heightMm: 34,
    description:
      'Нежная подвеска-галстук с идеально круглой жемчужиной для утончённого декольте.',
    silhouette: 'Подвеска',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 30,
    stockCount: 14,
    groupId: 'group_pendants',
  },
  {
    id: 'test_pendant_sapphire_drop',
    name: 'Кулон Xuping Sapphire Teardrop',
    collection: 'Xuping Royal',
    category: 'PENDANTS',
    shape: 'pendant-sapphire-drop',
    priceUah: 550,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'SAPPHIRE',
    weightGrams: 4.1,
    sizes: ['45 см'],
    lengthCm: 45,
    widthMm: 15,
    heightMm: 26,
    description:
      'Глубокая сапфировая капля в оправе из белого родия с бриллиантовым бейлом.',
    silhouette: 'Капля',
    bestseller: true,
    rating: 4.9,
    reviewsCount: 26,
    stockCount: 9,
    groupId: 'group_pendants',
  },
  {
    id: 'test_pendant_heart_pave',
    name: 'Кулон Xuping Heart Pavé',
    collection: 'Xuping Rose',
    category: 'PENDANTS',
    shape: 'pendant-heart-pave',
    priceUah: 410,
    defaultMetal: 'ROSE_GOLD_585',
    gemstone: 'DIAMOND',
    weightGrams: 3.2,
    sizes: ['42 см', '45 см'],
    lengthCm: 45,
    widthMm: 18,
    heightMm: 20,
    description:
      'Открытый контур сердца в розовом золоте, инкрустированный микро-кристаллами.',
    silhouette: 'Сердце',
    rating: 4.8,
    reviewsCount: 39,
    stockCount: 15,
    groupId: 'group_pendants',
  },
  {
    id: 'test_pendant_emerald_bar',
    name: 'Кулон Xuping Emerald Baguette',
    collection: 'Xuping Atelier',
    category: 'PENDANTS',
    shape: 'pendant-emerald-bar',
    priceUah: 520,
    oldPriceUah: 620,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'EMERALD',
    weightGrams: 3.8,
    sizes: ['45 см'],
    lengthCm: 45,
    widthMm: 10,
    heightMm: 28,
    description:
      'Минималистичный вертикальный багет из насыщенного изумруда в тёплой золотой оправе.',
    silhouette: 'Багет',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 20,
    stockCount: 10,
    groupId: 'group_pendants',
  },

  // ==================== 5 BROOCHES (Брошки) ====================
  {
    id: 'test_brooch_sunburst_pearl',
    name: 'Брошь Xuping Sunburst Pearl',
    collection: 'Xuping 18K',
    category: 'PENDANTS',
    shape: 'brooch-sunburst-pearl',
    priceUah: 490,
    oldPriceUah: 590,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'PEARL',
    weightGrams: 7.4,
    sizes: ['38 мм'],
    lengthCm: 3.8,
    widthMm: 38,
    heightMm: 38,
    description:
      'Сияющая брошь-солнце с лучами в позолоте 18K и крупной центральной жемчужиной.',
    silhouette: 'Брошь',
    bestseller: true,
    rating: 5.0,
    reviewsCount: 31,
    stockCount: 10,
    groupId: 'group_brooch',
  },
  {
    id: 'test_brooch_dragonfly_pave',
    name: 'Брошь Xuping Dragonfly Pavé',
    collection: 'Xuping Rhodium',
    category: 'PENDANTS',
    shape: 'brooch-dragonfly-pave',
    priceUah: 540,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'DIAMOND',
    weightGrams: 6.8,
    sizes: ['44 мм'],
    lengthCm: 4.4,
    widthMm: 44,
    heightMm: 34,
    description:
      'Изящная брошь-стрекоза в родии с россыпью сияющих фианитов по крыльям.',
    silhouette: 'Брошь',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 24,
    stockCount: 8,
    groupId: 'group_brooch',
  },
  {
    id: 'test_brooch_rose_bouquet',
    name: 'Брошь Xuping Rose Bouquet',
    collection: 'Xuping Rose',
    category: 'PENDANTS',
    shape: 'brooch-rose-bouquet',
    priceUah: 460,
    defaultMetal: 'ROSE_GOLD_585',
    gemstone: 'RUBY',
    weightGrams: 6.2,
    sizes: ['40 мм'],
    lengthCm: 4.0,
    widthMm: 30,
    heightMm: 40,
    description:
      'Флористическая брошь-веточка в розовом золоте с рубиновыми бутонами.',
    silhouette: 'Брошь',
    rating: 4.8,
    reviewsCount: 18,
    stockCount: 12,
    groupId: 'group_brooch',
  },
  {
    id: 'test_brooch_emerald_leaf',
    name: 'Брошь Xuping Emerald Leaf',
    collection: 'Xuping Atelier',
    category: 'PENDANTS',
    shape: 'brooch-emerald-leaf',
    priceUah: 520,
    oldPriceUah: 640,
    defaultMetal: 'YELLOW_GOLD_585',
    gemstone: 'EMERALD',
    weightGrams: 7.1,
    sizes: ['42 мм'],
    lengthCm: 4.2,
    widthMm: 28,
    heightMm: 42,
    description:
      'Ботанический золотой лист с насыщенной изумрудной вставкой для лацкана или платья.',
    silhouette: 'Брошь',
    newArrival: true,
    rating: 4.9,
    reviewsCount: 21,
    stockCount: 9,
    groupId: 'group_brooch',
  },
  {
    id: 'test_brooch_sapphire_bow',
    name: 'Брошь Xuping Sapphire Bow',
    collection: 'Xuping Royal',
    category: 'PENDANTS',
    shape: 'brooch-sapphire-bow',
    priceUah: 580,
    defaultMetal: 'WHITE_GOLD_750',
    gemstone: 'SAPPHIRE',
    weightGrams: 7.9,
    sizes: ['36 мм'],
    lengthCm: 3.6,
    widthMm: 36,
    heightMm: 34,
    description:
      'Кутюрная брошь-бант в белом родии с акцентным сапфировым центром.',
    silhouette: 'Брошь',
    bestseller: true,
    rating: 5.0,
    reviewsCount: 15,
    stockCount: 7,
    groupId: 'group_brooch',
  },
];

export const TEST_CATALOG_PRODUCTS: CatalogProduct[] = TEST_SPECS.map(
  (spec) => {
    const { photoUrl, arLayerUrl } = buildJewelryArtwork(
      spec.shape,
      spec.category,
      spec.defaultMetal,
      spec.gemstone
    );

    const isBrooch = spec.groupId === 'group_brooch';
    const isEar = spec.category === 'EARRINGS';
    const isNeck =
      !isBrooch && (spec.category === 'CHAINS' || spec.category === 'PENDANTS');

    const arContract = createDefaultArContract(spec.category, {
      sizeMm: {
        width: spec.widthMm,
        height: spec.heightMm,
      },
      layers: {
        primary: arLayerUrl,
        secondary: '',
        back: '',
        specularMask: '',
      },
      anchors: {
        attachPoint: { x: 0.5, y: isEar ? 0.16 : 0.5 },
        pivotPoint: { x: 0.5, y: isEar ? 0.16 : 0.5 },
      },
      physics: {
        enabled: !isBrooch && (isEar || spec.category === 'PENDANTS'),
        mode:
          !isBrooch && (isEar || spec.category === 'PENDANTS')
            ? 'PENDULUM'
            : 'RIGID',
        stiffness: 18,
        damping: 4.8,
        gravityScale: 1,
        maxSwingDeg: isEar ? 11 : 7,
      },
      occlusion: {
        mode: isNeck ? 'neck_edges' : isEar ? 'ear_lobe' : 'none',
        edgeFade: isNeck ? 0.14 : 0.08,
        applyToSecondary: false,
      },
      status: 'READY',
    });

    return {
      id: spec.id,
      name: spec.name,
      collection: spec.collection,
      category: spec.category,
      priceUah: spec.priceUah,
      oldPriceUah: spec.oldPriceUah,
      defaultMetal: spec.defaultMetal,
      availableMetals: [spec.defaultMetal],
      gemstone: spec.gemstone,
      weightGrams: spec.weightGrams,
      sizes: spec.sizes,
      lengthCm: spec.lengthCm,
      widthMm: spec.widthMm,
      heightMm: spec.heightMm,
      description: spec.description,
      silhouette: spec.silhouette,
      newArrival: Boolean(spec.newArrival),
      bestseller: Boolean(spec.bestseller),
      published: true,
      inStock: true,
      stockCount: spec.stockCount,
      photoUrl,
      rating: spec.rating,
      reviewsCount: spec.reviewsCount,
      groupIds: [spec.groupId],
      contractVersion: 2,
      arContract,
    };
  }
);
