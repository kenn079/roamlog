import React from 'react';
import type { PolaroidPresetId } from '../lib/polaroidStyles';

/**
 * Optional top-edge decoration rendered inside the Polaroid card
 * (currently used by Snowy Camp for delicate draped fairy lights).
 */
export function PolaroidTopDecor({
  styleId,
  className = '',
}: {
  styleId: PolaroidPresetId;
  className?: string;
}): React.ReactElement | null {
  if (styleId !== 'xmas-snow') return null;

  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 256 22"
      preserveAspectRatio="none"
      fill="none"
      className={`pointer-events-none absolute top-0 left-0 right-0 w-full z-10 ${className}`}
    >
      <path
        d="M0 3 Q64 14 128 5 Q192 14 256 3"
        stroke="var(--p-lights-wire)"
        strokeWidth="0.95"
        opacity="0.75"
      />
      <g>
        <rect x="37" y="7" width="2" height="2" rx="0.5" fill="var(--p-lights-wire)" />
        <circle cx="38" cy="10.2" r="2.2" fill="var(--p-bulb-warm)" />
        <rect x="82" y="7.5" width="2" height="2" rx="0.5" fill="var(--p-lights-wire)" />
        <circle cx="83" cy="10.6" r="2" fill="var(--p-bulb-rust)" />
        <rect x="127" y="4" width="2" height="2" rx="0.5" fill="var(--p-lights-wire)" />
        <circle cx="128" cy="7.2" r="2.2" fill="var(--p-bulb-warm)" />
        <rect x="172" y="7.5" width="2" height="2" rx="0.5" fill="var(--p-lights-wire)" />
        <circle cx="173" cy="10.6" r="2" fill="var(--p-bulb-sage)" />
        <rect x="217" y="7" width="2" height="2" rx="0.5" fill="var(--p-lights-wire)" />
        <circle cx="218" cy="10.2" r="2.2" fill="var(--p-bulb-warm)" />
      </g>
    </svg>
  );
}

/**
 * Full-width minimalist fine-line storybook illustration printed across the
 * Polaroid bottom chin. Colours come from `--p-*` CSS variables defined per style
 * and per Light/Dark theme in index.css.
 */
export function PolaroidChinArt({
  styleId,
  className = '',
}: {
  styleId: PolaroidPresetId;
  className?: string;
}): React.ReactElement | null {
  if (styleId === 'classic') return null;

  if (styleId === 'xmas-plaid') {
    return (
      <svg
        aria-hidden="true"
        data-testid="polaroid-chin-art-xmas-plaid"
        viewBox="0 0 240 60"
        fill="none"
        className={`w-full select-none pointer-events-none ${className}`}
      >
        {/* Fine stitched blanket baseline */}
        <line
          x1="4"
          y1="53"
          x2="236"
          y2="53"
          stroke="var(--p-ink)"
          strokeWidth="0.75"
          strokeDasharray="3 3"
          opacity="0.4"
        />
        {/* Left pine sprig & berries */}
        <g stroke="var(--p-pine)" strokeWidth="1.05" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 46 C26 44, 40 40, 56 35" />
          <path d="M22 44 L18 37 M32 42 L28 34 M42 39 L39 31 M28 43 L35 48 M40 40 L48 45" />
        </g>
        <g fill="var(--p-ink)">
          <circle cx="52" cy="40" r="1.8" opacity="0.85" />
          <circle cx="56.5" cy="42.5" r="1.5" opacity="0.75" />
          <circle cx="53.5" cy="45" r="1.3" opacity="0.65" />
        </g>
        {/* Steaming enamel camp mug */}
        <g stroke="var(--p-ink)" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
          <path d="M125 22 Q122 17 125 12" strokeWidth="0.9" opacity="0.6" />
          <path d="M132 21 Q135 16 132 11" strokeWidth="0.9" opacity="0.6" />
          <rect
            x="119"
            y="26"
            width="18"
            height="20"
            rx="2.8"
            fill="var(--p-ink)"
            fillOpacity="0.14"
          />
          <line x1="118" y1="26" x2="138" y2="26" strokeWidth="1.4" />
          <path d="M137 30 C143 30, 143 41, 137 41" />
          <path
            d="M128 33 L128 39 M125.5 34.5 L130.5 37.5 M130.5 34.5 L125.5 37.5"
            strokeWidth="0.8"
            opacity="0.7"
          />
        </g>
        {/* Stacked Christmas gift parcels with ribbon bow */}
        <g stroke="var(--p-ink)" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
          <rect
            x="158"
            y="27"
            width="32"
            height="20"
            rx="1.5"
            fill="var(--p-ink)"
            fillOpacity="0.16"
          />
          <rect
            x="156"
            y="23"
            width="36"
            height="4.5"
            rx="1"
            fill="var(--p-ink)"
            fillOpacity="0.22"
          />
          <line x1="174" y1="23" x2="174" y2="47" strokeWidth="1.1" />
          <path
            d="M174 23 C168 15.5, 161 17.5, 163.5 21.5 C165.5 24, 170.5 23.5, 174 23 Z"
            fill="var(--p-ink)"
            fillOpacity="0.18"
          />
          <path
            d="M174 23 C180 15.5, 187 17.5, 184.5 21.5 C182.5 24, 177.5 23.5, 174 23 Z"
            fill="var(--p-ink)"
            fillOpacity="0.18"
          />
        </g>
        <g stroke="var(--p-pine)" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
          <rect
            x="195"
            y="33"
            width="22"
            height="14"
            rx="1.2"
            fill="var(--p-pine)"
            fillOpacity="0.18"
          />
          <line x1="206" y1="33" x2="206" y2="47" strokeWidth="0.95" />
          <line x1="195" y1="40" x2="217" y2="40" strokeWidth="0.95" />
          <path d="M206 33 C202.5 28.5, 199 30, 200.5 32.5 M206 33 C209.5 28.5, 213 30, 211.5 32.5" />
        </g>
        {/* Warm golden star glints */}
        <g stroke="var(--p-gold)" strokeLinecap="round">
          <path d="M96 15 L96 20 M93.5 17.5 L98.5 17.5" strokeWidth="0.9" />
          <path d="M214 14 L214 18 M212 16 L216 16" strokeWidth="0.85" />
          <circle cx="152" cy="14" r="1" fill="var(--p-gold)" stroke="none" opacity="0.8" />
        </g>
      </svg>
    );
  }

  if (styleId === 'xmas-snow') {
    return (
      <svg
        aria-hidden="true"
        data-testid="polaroid-chin-art-xmas-snow"
        viewBox="0 0 240 60"
        fill="none"
        className={`w-full select-none pointer-events-none ${className}`}
      >
        {/* Snowdrift ridge */}
        <path
          d="M2 53 Q68 46 134 51 T238 49"
          stroke="var(--p-ridge)"
          strokeWidth="0.95"
          opacity="0.65"
        />
        {/* Delicate geometric snowflakes */}
        <g stroke="var(--p-ink)" strokeWidth="0.85" strokeLinecap="round" opacity="0.55">
          <path d="M24 14 L24 22 M20.5 16 L27.5 20 M27.5 16 L20.5 20" />
          <path d="M138 11 L138 17 M135.4 12.5 L140.6 15.5 M140.6 12.5 L135.4 15.5" />
          <circle cx="62" cy="14" r="1" fill="var(--p-ink)" stroke="none" />
          <circle cx="164" cy="19" r="0.9" fill="var(--p-ink)" stroke="none" />
          <circle cx="222" cy="13" r="1" fill="var(--p-ink)" stroke="none" />
        </g>
        {/* Left small pine */}
        <g stroke="var(--p-ink)" strokeWidth="1.05" strokeLinejoin="round" strokeLinecap="round">
          <polygon points="34,30 26,48 42,48" fill="var(--p-ink)" fillOpacity="0.14" />
          <line x1="34" y1="48" x2="34" y2="51" />
        </g>
        {/* RoamLog A-Frame camp tent */}
        <g stroke="var(--p-accent)" strokeWidth="1.15" strokeLinejoin="round" strokeLinecap="round">
          <polygon points="74,27 56,50 92,50" fill="var(--p-accent)" fillOpacity="0.2" />
          <polygon points="74,27 79,50 69,50" fill="var(--p-accent)" fillOpacity="0.34" />
          <line x1="74" y1="27" x2="74" y2="23.5" strokeWidth="0.9" />
        </g>
        {/* Tiny campfire */}
        <g strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M107 40 C104.5 43.5, 104 46, 107 48 C110 46, 109.5 43.5, 107 40 Z"
            stroke="var(--p-gold)"
            strokeWidth="1"
            fill="var(--p-gold)"
            fillOpacity="0.35"
          />
          <line x1="102" y1="50" x2="112" y2="48" stroke="var(--p-ink)" strokeWidth="1.2" />
          <line x1="102" y1="48" x2="112" y2="50" stroke="var(--p-ink)" strokeWidth="1.2" />
        </g>
        {/* Hero decorated Christmas tree + companion pine */}
        <g stroke="var(--p-ink)" strokeWidth="1.15" strokeLinejoin="round" strokeLinecap="round">
          <polygon points="214,29 207,40 221,40" fill="var(--p-ink)" fillOpacity="0.12" />
          <polygon points="214,36 205,49 223,49" fill="var(--p-ink)" fillOpacity="0.16" />
          <line x1="214" y1="49" x2="214" y2="51.5" />
          <polygon points="184,12 173,25 195,25" fill="var(--p-ink)" fillOpacity="0.22" />
          <polygon points="184,20 169,36 199,36" fill="var(--p-ink)" fillOpacity="0.18" />
          <polygon points="184,29 164,47 204,47" fill="var(--p-ink)" fillOpacity="0.14" />
          <rect
            x="181.5"
            y="47"
            width="5"
            height="4.5"
            rx="0.6"
            fill="var(--p-ink)"
            fillOpacity="0.3"
          />
          <path d="M174 24 Q184 28 194 24" strokeWidth="0.75" opacity="0.6" />
          <path d="M170 35 Q184 40 198 35" strokeWidth="0.75" opacity="0.6" />
        </g>
        {/* Tree topper star & ornaments */}
        <g stroke="var(--p-gold)" strokeLinecap="round">
          <path d="M184 4.5 L184 10.5 M181 7.5 L187 7.5" strokeWidth="1.05" />
          <circle cx="180" cy="22" r="1.2" fill="var(--p-gold)" stroke="none" />
          <circle cx="190" cy="31" r="1.2" fill="var(--p-gold)" stroke="none" />
          <circle cx="176" cy="41" r="1.2" fill="var(--p-gold)" stroke="none" />
        </g>
        <g fill="var(--p-accent)">
          <circle cx="188" cy="24" r="1.2" />
          <circle cx="178" cy="33" r="1.2" />
          <circle cx="192" cy="42" r="1.3" />
        </g>
      </svg>
    );
  }

  if (styleId === 'xmas-hat') {
    return (
      <svg
        aria-hidden="true"
        data-testid="polaroid-chin-art-xmas-hat"
        viewBox="0 0 240 60"
        fill="none"
        className={`w-full select-none pointer-events-none ${className}`}
      >
        {/* Nordic fair-isle knit stitch border */}
        <g
          stroke="var(--p-muted)"
          strokeWidth="0.85"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity="0.65"
        >
          <path d="M4 54 L10 49 L16 54 L22 49 L28 54 L34 49 L40 54 L46 49 L52 54 L58 49 L64 54 L70 49 L76 54 L82 49 L88 54 L94 49 L100 54 L106 49 L112 54 L118 49 L124 54 L130 49 L136 54 L142 49 L148 54 L154 49 L160 54 L166 49 L172 54 L178 49 L184 54 L190 49 L196 54 L202 49 L208 54 L214 49 L220 54 L226 49 L232 54" />
          {[10, 34, 58, 82, 106, 130, 154, 178, 202, 226].map((cx) => (
            <circle key={cx} cx={cx} cy="54" r="0.8" fill="var(--p-muted)" stroke="none" />
          ))}
        </g>
        {/* Left twin jingle bells with ribbon bow */}
        <g stroke="var(--p-ink)" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M36 22 C31 17, 26 19, 28 22.5 C29.5 24.5, 33 23.5, 36 22 Z"
            fill="var(--p-ink)"
            fillOpacity="0.18"
          />
          <path
            d="M36 22 C41 17, 46 19, 44 22.5 C42.5 24.5, 39 23.5, 36 22 Z"
            fill="var(--p-ink)"
            fillOpacity="0.18"
          />
          <path
            d="M33 24 C28 26, 25 32, 23 36 L34 39 C35 34, 36 29, 35 24 Z"
            fill="var(--p-ink)"
            fillOpacity="0.18"
          />
          <circle cx="28" cy="39" r="1.4" fill="var(--p-ink)" />
          <path
            d="M38 24 C43 26, 46 32, 48 36 L37 39 C36 34, 35 29, 36 24 Z"
            fill="var(--p-ink)"
            fillOpacity="0.14"
          />
          <circle cx="43" cy="39" r="1.4" fill="var(--p-ink)" />
        </g>
        {/* Warm golden sparkles */}
        <g stroke="var(--p-gold)" strokeLinecap="round">
          <path d="M108 15 L108 21 M105 18 L111 18" strokeWidth="0.95" />
          <path d="M142 9 L142 13.5 M139.8 11.2 L144.2 11.2" strokeWidth="0.85" />
          <path d="M222 14 L222 19 M219.5 16.5 L224.5 16.5" strokeWidth="0.9" />
          <circle cx="82" cy="28" r="1" fill="var(--p-gold)" stroke="none" opacity="0.8" />
          <circle cx="132" cy="27" r="0.9" fill="var(--p-gold)" stroke="none" opacity="0.75" />
        </g>
        {/* Right sculpted plush Santa Hat with scalloped wool cuff & pom-pom */}
        <g stroke="var(--p-ink)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M156 34 C159 19, 171 9, 187 10.5 C197 11.5, 204 16, 208 23.5 C209.5 26.5, 211.5 29, 214 30 C206 27.5, 201 27, 198 34 Z"
            fill="var(--p-ink)"
            fillOpacity="0.18"
          />
          <path d="M180 17.5 C186 18, 192 20.5, 196 24.5" strokeWidth="0.9" opacity="0.65" />
          <path d="M170 25 C175 23.5, 182 24.5, 186 28" strokeWidth="0.85" opacity="0.5" />
          <path
            d="M151 35.5 C151 32.5, 155 31.5, 158 33 C161 31, 166 31, 169 33 C172 31, 177 31, 180 33 C183 31, 188 31, 191 33 C194 31, 199 31.5, 201 34.5 C202.5 37.5, 200 41, 196.5 41.5 L155.5 41.5 C152 41, 150.5 38.5, 151 35.5 Z"
            fill="var(--p-ink)"
            fillOpacity="0.28"
          />
          <circle cx="218" cy="32.5" r="4.8" fill="var(--p-ink)" fillOpacity="0.28" />
          <path d="M216.2 30.8 C217 29.8, 219 29.8, 219.8 30.8" strokeWidth="0.8" opacity="0.65" />
        </g>
      </svg>
    );
  }

  // 'xmas-sleigh' — Starry Reindeer & Sleigh Panorama
  return (
    <svg
      aria-hidden="true"
      data-testid="polaroid-chin-art-xmas-sleigh"
      viewBox="0 0 240 62"
      fill="none"
      className={`w-full select-none pointer-events-none ${className}`}
    >
      {/* Distant snow ridge & minimalist pines */}
      <g fill="var(--p-ridge)" stroke="var(--p-ridge)">
        <path d="M2 58 Q62 49 124 55 T238 52" fill="none" strokeWidth="0.9" opacity="0.5" />
        <polygon points="18,56 22,47 26,56" stroke="none" opacity="0.35" />
        <polygon points="24,56 27,50 30,56" stroke="none" opacity="0.25" />
        <polygon points="208,54 212.5,44 217,54" stroke="none" opacity="0.35" />
        <polygon points="216,54 219.5,47.5 223,54" stroke="none" opacity="0.25" />
      </g>
      {/* Crescent moon, stars & dotted flight trail */}
      <g>
        <path
          d="M16 11 A6.5 6.5 0 1 0 22.5 17.5 A5.2 5.2 0 1 1 16 11 Z"
          fill="var(--p-gold)"
          opacity="0.85"
        />
        <path
          d="M40 7 L40 12 M37.5 9.5 L42.5 9.5"
          stroke="var(--p-gold)"
          strokeWidth="0.9"
          strokeLinecap="round"
        />
        <path
          d="M116 6 L116 10 M114 8 L118 8"
          stroke="var(--p-gold)"
          strokeWidth="0.85"
          strokeLinecap="round"
          opacity="0.85"
        />
        <path
          d="M224 10 L224 14.5 M221.8 12.2 L226.2 12.2"
          stroke="var(--p-gold)"
          strokeWidth="0.9"
          strokeLinecap="round"
        />
        <circle cx="88" cy="11" r="0.9" fill="var(--p-gold)" opacity="0.7" />
        <circle cx="164" cy="7" r="0.9" fill="var(--p-gold)" opacity="0.75" />
        <path
          d="M6 39 C16 42, 26 40, 36 35"
          stroke="var(--p-gold)"
          strokeWidth="0.9"
          strokeDasharray="1.8 3"
          strokeLinecap="round"
          opacity="0.7"
        />
        <path
          d="M12 44 C22 46, 30 44, 38 40"
          stroke="var(--p-gold)"
          strokeWidth="0.75"
          strokeDasharray="1.2 3.2"
          strokeLinecap="round"
          opacity="0.45"
        />
      </g>
      {/* Vintage scrolled sleigh with gifts */}
      <g stroke="var(--p-ink)" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M47 26 C46 21, 50 18.5, 54 20 C56.5 21, 57.5 23.5, 57 26.5"
          fill="var(--p-ink)"
          fillOpacity="0.14"
        />
        <rect
          x="57"
          y="21.5"
          width="7.5"
          height="6"
          rx="0.8"
          fill="var(--p-ink)"
          fillOpacity="0.18"
        />
        <line x1="60.8" y1="21.5" x2="60.8" y2="27.5" strokeWidth="0.8" />
        <path
          d="M59 21.5 C59 19.5, 60.8 20, 60.8 21.5 C60.8 20, 62.6 19.5, 62.6 21.5"
          strokeWidth="0.8"
        />
        <path
          d="M42 25 C40 22, 42.5 19.5, 45 21 C45.5 24.5, 48 27, 54 27.5 L66 27.5 C70 27.5, 73 25.5, 74.5 22.5 C76 20, 79 20.5, 78.5 23 C78 26.5, 74.5 34.5, 67 35.5 L49.5 35.5 C44.5 35.5, 42.5 30.5, 42 25 Z"
          fill="var(--p-ink)"
          fillOpacity="0.22"
        />
        <path d="M47 32 L66 32 C69.5 32, 72 30.2, 73.5 27.5" strokeWidth="0.75" opacity="0.55" />
        <line x1="51" y1="35.5" x2="49.5" y2="41.5" strokeWidth="1" />
        <line x1="65.5" y1="35.5" x2="67" y2="41.5" strokeWidth="1" />
        <path
          d="M40 41.5 L74 41.5 C79 41.5, 82.5 38.5, 81.5 35.5 C81 34, 79 34, 78.5 35.5"
          strokeWidth="1.2"
        />
      </g>
      {/* Tiny warm lantern on sleigh prow */}
      <g fill="var(--p-gold)">
        <circle cx="78.5" cy="26.5" r="2.6" opacity="0.25" />
        <circle cx="78.5" cy="26.5" r="1.2" />
      </g>
      {/* Sweeping harness reins */}
      <g stroke="var(--p-ink)" strokeWidth="0.75" opacity="0.6" strokeLinecap="round">
        <path d="M76 25 Q98 31 122 25" />
        <path d="M77 27 Q102 34 127 29" />
        <path d="M148 23 Q162 27 177 20" />
      </g>
      {/* Rear leaping reindeer */}
      <g stroke="var(--p-ink)" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M118 29 C120 26.5, 126 25.5, 134 25 C139 24.5, 142.5 21.5, 144.5 17.5 C145.5 15.5, 147 14.5, 149 14.5 L153.5 16 C153 17.5, 151.2 18.2, 149 18.2 L147.2 21.5 C146 25.5, 143 29.5, 138 30.8 C132 32.2, 124 32, 118 29 Z"
          fill="var(--p-ink)"
          fillOpacity="0.24"
        />
        <path d="M118 29 L115.5 27.5" strokeWidth="1.2" />
        <path d="M146.5 15.2 L144.8 13.5" strokeWidth="0.95" />
        <path
          d="M148 14.5 C147.5 11.5, 146 9.5, 144 8 M147 11.8 L149.5 10.2 M146 10 L143.5 10.5 M149 14.5 C149.8 11.8, 151.2 10.2, 152.5 9"
          strokeWidth="0.9"
        />
        <path d="M122 30.2 L117.5 36 L112.5 40.5" />
        <path d="M125 30.8 L122.5 36.5 L119 41.5" />
        <path d="M140.5 29.5 L145.5 33.5 L142.5 38.5" />
        <path d="M143 28.2 L149.5 31.2 L152.5 35.5" />
      </g>
      <path
        d="M142.5 21.5 L146.8 23.2"
        stroke="var(--p-accent)"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <circle cx="147.2" cy="24.2" r="1.1" fill="var(--p-gold)" />
      {/* Lead leaping reindeer */}
      <g stroke="var(--p-ink)" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round">
        <path
          d="M172 24 C174.5 21.2, 181 20, 189 19.5 C194.5 19, 198 15.8, 200.2 11.8 C201.2 9.8, 202.8 8.8, 204.8 8.8 L209.5 10.4 C209 12, 207.2 12.6, 205 12.6 L203 16 C201.8 20.2, 198.8 24.2, 193.5 25.6 C187 27.2, 178.5 27, 172 24 Z"
          fill="var(--p-ink)"
          fillOpacity="0.28"
        />
        <path d="M172 24 L169.2 22.4" strokeWidth="1.2" />
        <path d="M202.2 9.5 L200.5 7.8" strokeWidth="0.95" />
        <path
          d="M203.8 8.8 C203.2 5.6, 201.5 3.6, 199.2 2.2 M202.6 6 L205.4 4.4 M201.5 4.2 L198.8 4.8 M204.8 8.8 C205.8 6, 207.2 4.4, 208.8 3.2"
          strokeWidth="0.95"
        />
        <path d="M176.2 25.2 L171.5 31.2 L166.2 35.8" />
        <path d="M179.5 25.8 L176.8 31.8 L173 37" />
        <path d="M196 24.4 L201.2 28.4 L198 33.5" />
        <path d="M198.5 23 L205.2 26.2 L208.5 30.5" />
      </g>
      <path
        d="M198.2 16 L202.8 17.8"
        stroke="var(--p-accent)"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
      <circle cx="203.2" cy="18.8" r="1.15" fill="var(--p-gold)" />
      <circle cx="210" cy="10.6" r="1.4" fill="var(--p-accent)" />
    </svg>
  );
}
