/**
 * High-craft procedural photographic scene engine.
 * Renders 12 rich atmospheric artworks as crisp inline SVG data URIs with zero external network requests.
 */

export type SceneKey =
  | 'kyoto-autumn-torii'
  | 'swiss-alps-golden-ridge'
  | 'tokyo-rain-reflections'
  | 'coastal-lighthouse-dusk'
  | 'botanical-conservatory'
  | 'home-studio-morning'
  | 'stargazing-desert-camp'
  | 'harbor-fishing-boats'
  | 'nordic-fjord-mist'
  | 'provence-lavender-sunset'
  | 'moroccan-courtyard-shadows'
  | 'iceland-aurora-lagoon';

function toSvgDataUri(svg: string): string {
  const compact = svg.replace(/\s{2,}/g, ' ').replace(/>\s+</g, '><').trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(compact)}`;
}

const SCENE_SVGS: Record<SceneKey, string> = {
  'kyoto-autumn-torii': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#2b1736"/><stop offset="45%" stop-color="#8f3636"/><stop offset="100%" stop-color="#f2a25c"/>
      </linearGradient>
      <radialGradient id="sun" cx="50%" cy="62%" r="36%">
        <stop offset="0%" stop-color="#ffe7b3" stop-opacity="0.95"/><stop offset="55%" stop-color="#f58a42" stop-opacity="0.4"/><stop offset="100%" stop-color="#f58a42" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="path" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#5a3c35"/><stop offset="100%" stop-color="#1e1518"/>
      </linearGradient>
    </defs>
    <rect width="800" height="600" fill="url(#sky)"/>
    <rect width="800" height="600" fill="url(#sun)"/>
    <path d="M0 350 Q220 260 400 320 T800 300 L800 600 L0 600 Z" fill="#29141d"/>
    <polygon points="355,390 445,390 610,600 190,600" fill="url(#path)"/>
    <g fill="#1c0d14" opacity="0.88">
      <circle cx="95" cy="140" r="95"/><circle cx="195" cy="95" r="85"/><circle cx="695" cy="120" r="105"/><circle cx="595" cy="85" r="78"/>
    </g>
    <g fill="#c9362b" opacity="0.85">
      <circle cx="145" cy="185" r="52"/><circle cx="240" cy="145" r="44"/><circle cx="640" cy="175" r="58"/><circle cx="555" cy="130" r="40"/>
    </g>
    <g fill="#f06f37" opacity="0.72">
      <circle cx="180" cy="205" r="32"/><circle cx="605" cy="200" r="36"/><circle cx="285" cy="175" r="24"/>
    </g>
    <!-- Receding vermilion torii gates -->
    <g fill="#9e241b">
      <rect x="355" y="290" width="8" height="110"/><rect x="437" y="290" width="8" height="110"/><rect x="342" y="292" width="116" height="9" rx="3"/><rect x="352" y="310" width="96" height="6"/>
    </g>
    <g fill="#c72f22">
      <rect x="315" y="232" width="13" height="205"/><rect x="472" y="232" width="13" height="205"/><rect x="292" y="234" width="216" height="14" rx="4"/><rect x="308" y="262" width="184" height="9"/>
    </g>
    <g fill="#e03a28">
      <rect x="242" y="135" width="22" height="405"/><rect x="536" y="135" width="22" height="405"/><path d="M204 128 Q400 154 596 128 L586 154 Q400 176 214 154 Z"/><rect x="228" y="188" width="344" height="14" rx="2"/><rect x="392" y="155" width="16" height="36" fill="#1b1418"/>
    </g>
    <rect x="242" y="490" width="22" height="50" fill="#1a1216"/><rect x="536" y="490" width="22" height="50" fill="#1a1216"/>
    <!-- Warm hanging stone lanterns -->
    <circle cx="290" cy="435" r="26" fill="#ffd479" opacity="0.28"/><rect x="284" y="427" width="12" height="16" rx="2" fill="#ffe7a8"/>
    <circle cx="510" cy="435" r="26" fill="#ffd479" opacity="0.28"/><rect x="504" y="427" width="12" height="16" rx="2" fill="#ffe7a8"/>
    <g fill="#ff9f43" opacity="0.8">
      <ellipse cx="310" cy="520" rx="6" ry="3"/><ellipse cx="470" cy="545" rx="7" ry="3"/><ellipse cx="385" cy="560" rx="5" ry="2.5"/><ellipse cx="430" cy="505" rx="4" ry="2"/>
    </g>
  </svg>`,

  'swiss-alps-golden-ridge': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0%" stop-color="#1c2a59"/><stop offset="48%" stop-color="#5d5c94"/><stop offset="82%" stop-color="#e39278"/><stop offset="100%" stop-color="#ffd59e"/>
      </linearGradient>
      <radialGradient id="glow" cx="76%" cy="32%" r="34%">
        <stop offset="0%" stop-color="#fff4cc" stop-opacity="0.95"/><stop offset="50%" stop-color="#f7b267" stop-opacity="0.38"/><stop offset="100%" stop-color="#f7b267" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="mist" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#ffe7cf" stop-opacity="0"/><stop offset="100%" stop-color="#ffe7cf" stop-opacity="0.52"/>
      </linearGradient>
    </defs>
    <rect width="800" height="500" fill="url(#sky)"/>
    <rect width="800" height="500" fill="url(#glow)"/>
    <polygon points="0,330 135,165 250,245 380,108 510,220 650,132 800,250 800,500 0,500" fill="#3a456e"/>
    <!-- Alpenglow sunlit faces -->
    <polygon points="380,108 425,185 375,245 322,190" fill="#f7b78d" opacity="0.85"/>
    <polygon points="650,132 710,205 642,265 604,200" fill="#ffd1a3" opacity="0.82"/>
    <polygon points="135,165 182,218 140,260 100,225" fill="#e89f86" opacity="0.72"/>
    <!-- Mid ridge -->
    <polygon points="0,350 185,225 335,320 505,195 695,315 800,270 800,500 0,500" fill="#23314c"/>
    <polygon points="505,195 572,262 510,310 468,255" fill="#e9a17a" opacity="0.5"/>
    <!-- Valley mist -->
    <rect x="0" y="295" width="800" height="125" fill="url(#mist)"/>
    <!-- Foreground pine ridge -->
    <polygon points="0,400 140,340 285,392 460,362 635,412 800,355 800,500 0,500" fill="#13222b"/>
    <!-- Alpine chalet light -->
    <polygon points="248,392 266,380 284,392 284,412 248,412" fill="#0d171f"/>
    <rect x="260" y="397" width="8" height="8" fill="#ffd97d"/>
    <circle cx="264" cy="401" r="22" fill="#ffd97d" opacity="0.22"/>
  </svg>`,

  'tokyo-rain-reflections': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">
    <defs>
      <linearGradient id="night" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#090c1a"/><stop offset="55%" stop-color="#141933"/><stop offset="100%" stop-color="#1d1832"/>
      </linearGradient>
      <linearGradient id="wet" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#14182b"/><stop offset="100%" stop-color="#090b14"/>
      </linearGradient>
    </defs>
    <rect width="600" height="800" fill="url(#night)"/>
    <!-- Alley buildings -->
    <rect x="0" y="40" width="165" height="510" fill="#0e1224"/>
    <rect x="435" y="20" width="165" height="530" fill="#0d1122"/>
    <rect x="165" y="130" width="60" height="390" fill="#151b35"/>
    <rect x="375" y="110" width="60" height="410" fill="#151b35"/>
    <!-- Glowing neon signs -->
    <rect x="122" y="135" width="44" height="128" rx="6" fill="#ff3b7f"/>
    <rect x="130" y="148" width="28" height="102" rx="3" fill="#ff8db6" opacity="0.7"/>
    <rect x="432" y="110" width="46" height="145" rx="6" fill="#29d3f5"/>
    <rect x="441" y="125" width="28" height="114" rx="3" fill="#aef4ff" opacity="0.72"/>
    <rect x="172" y="295" width="48" height="75" rx="5" fill="#ffb703"/>
    <rect x="384" y="275" width="44" height="88" rx="5" fill="#ff5449"/>
    <!-- Lanterns -->
    <circle cx="230" cy="390" r="14" fill="#ff9f43"/><circle cx="230" cy="390" r="36" fill="#ff9f43" opacity="0.22"/>
    <circle cx="370" cy="395" r="14" fill="#ff6b6b"/><circle cx="370" cy="395" r="36" fill="#ff6b6b" opacity="0.22"/>
    <!-- Wet street surface -->
    <rect x="0" y="510" width="600" height="290" fill="url(#wet)"/>
    <!-- Neon puddle reflections -->
    <g opacity="0.48">
      <rect x="115" y="535" width="58" height="175" rx="20" fill="#ff3b7f"/>
      <rect x="425" y="530" width="60" height="190" rx="20" fill="#29d3f5"/>
      <rect x="176" y="545" width="54" height="140" rx="18" fill="#ffb703"/>
      <rect x="366" y="540" width="50" height="150" rx="18" fill="#ff5449"/>
    </g>
    <!-- Umbrella silhouette -->
    <path d="M250 470 Q300 415 350 470 Z" fill="#18213b"/>
    <path d="M250 470 Q300 426 350 470" stroke="#7dd3fc" stroke-width="2.5" fill="none" opacity="0.65"/>
    <rect x="292" y="470" width="16" height="82" rx="6" fill="#0b0d17"/>
    <!-- Diagonal rain streaks -->
    <g stroke="#b8e2ff" stroke-width="1.2" opacity="0.28">
      <line x1="80" y1="60" x2="62" y2="180"/><line x1="210" y1="40" x2="192" y2="175"/><line x1="340" y1="90" x2="320" y2="230"/>
      <line x1="490" y1="50" x2="472" y2="190"/><line x1="145" y1="310" x2="128" y2="440"/><line x1="440" y1="320" x2="422" y2="465"/>
      <line x1="295" y1="190" x2="278" y2="320"/><line x1="530" y1="260" x2="514" y2="395"/>
    </g>
  </svg>`,

  'coastal-lighthouse-dusk': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
    <defs>
      <linearGradient id="dusk" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#171936"/><stop offset="48%" stop-color="#483669"/><stop offset="82%" stop-color="#c96f73"/><stop offset="100%" stop-color="#f7b279"/>
      </linearGradient>
      <linearGradient id="beam" x1="0" y1="0" x2="1" y2="0.15">
        <stop offset="0%" stop-color="#fff4c4" stop-opacity="0.88"/><stop offset="100%" stop-color="#fff4c4" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#2c2d52"/><stop offset="100%" stop-color="#11162a"/>
      </linearGradient>
    </defs>
    <rect width="800" height="405" fill="url(#dusk)"/>
    <circle cx="620" cy="290" r="46" fill="#ffdda1" opacity="0.88"/>
    <rect x="0" y="385" width="800" height="215" fill="url(#sea)"/>
    <!-- Sunset shimmer -->
    <g fill="#f7b279" opacity="0.45">
      <rect x="572" y="405" width="96" height="5" rx="2"/><rect x="550" y="422" width="134" height="5" rx="2"/>
      <rect x="582" y="442" width="76" height="4" rx="2"/><rect x="562" y="465" width="110" height="4" rx="2"/>
    </g>
    <!-- Headland cliff -->
    <path d="M0 345 L180 330 L278 368 L355 445 L410 600 L0 600 Z" fill="#171a2b"/>
    <path d="M0 375 L155 362 L240 420 L290 600 L0 600 Z" fill="#0f111e"/>
    <!-- Lighthouse beam -->
    <polygon points="228,195 800,85 800,275" fill="url(#beam)"/>
    <!-- Lighthouse tower -->
    <polygon points="200,338 212,210 236,210 248,338" fill="#f1f5f9"/>
    <polygon points="206,278 242,278 244,302 204,302" fill="#d9383a"/>
    <polygon points="210,235 238,235 240,256 208,256" fill="#d9383a"/>
    <rect x="208" y="190" width="32" height="22" rx="3" fill="#fff3b0"/>
    <polygon points="205,190 224,168 243,190" fill="#1e293b"/>
    <circle cx="224" cy="200" r="34" fill="#fff3b0" opacity="0.34"/>
  </svg>`,

  'botanical-conservatory': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">
    <defs>
      <linearGradient id="glass" x1="0" y1="0" x2="0.4" y2="1">
        <stop offset="0%" stop-color="#e3f6ef"/><stop offset="55%" stop-color="#b6e2d3"/><stop offset="100%" stop-color="#6cb89d"/>
      </linearGradient>
      <linearGradient id="ray" x1="0" y1="0" x2="0.6" y2="1">
        <stop offset="0%" stop-color="#fffbe6" stop-opacity="0.72"/><stop offset="100%" stop-color="#fffbe6" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="600" height="800" fill="url(#glass)"/>
    <!-- Arched Victorian iron dome ribs -->
    <g fill="none" stroke="#2d544c" stroke-width="4" opacity="0.55">
      <path d="M40 800 L40 270 Q300 -10 560 270 L560 800"/>
      <path d="M120 800 L120 290 Q300 60 480 290 L480 800"/>
      <path d="M210 800 L210 310 Q300 140 390 310 L390 800"/>
      <line x1="300" y1="95" x2="300" y2="800"/>
      <line x1="40" y1="265" x2="560" y2="265"/>
      <line x1="40" y1="410" x2="560" y2="410"/>
    </g>
    <!-- Diagonal sunbeams -->
    <polygon points="110,80 280,80 480,800 220,800" fill="url(#ray)"/>
    <polygon points="320,120 450,120 600,660 450,660" fill="url(#ray)"/>
    <!-- Lush tropical foliage silhouettes -->
    <g fill="#1c5d48">
      <ellipse cx="115" cy="540" rx="145" ry="70" transform="rotate(-24 115 540)"/>
      <ellipse cx="485" cy="520" rx="150" ry="72" transform="rotate(22 485 520)"/>
      <ellipse cx="300" cy="645" rx="220" ry="95"/>
    </g>
    <g fill="#2e8562">
      <ellipse cx="170" cy="610" rx="120" ry="52" transform="rotate(-18 170 610)"/>
      <ellipse cx="430" cy="615" rx="128" ry="56" transform="rotate(16 430 615)"/>
      <circle cx="300" cy="485" r="78"/>
    </g>
    <g fill="#57b887" opacity="0.85">
      <ellipse cx="265" cy="445" rx="46" ry="20" transform="rotate(-35 265 445)"/>
      <ellipse cx="342" cy="450" rx="46" ry="20" transform="rotate(30 342 450)"/>
      <ellipse cx="120" cy="680" rx="90" ry="42" transform="rotate(-12 120 680)"/>
    </g>
    <!-- Stone walkway -->
    <polygon points="245,670 355,670 420,800 180,800" fill="#d9e4dc"/>
    <rect x="0" y="745" width="600" height="55" fill="#133d30" opacity="0.65"/>
  </svg>`,

  'home-studio-morning': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
    <defs>
      <linearGradient id="wall" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f7efe4"/><stop offset="100%" stop-color="#decbb5"/>
      </linearGradient>
      <linearGradient id="desk" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#c69666"/><stop offset="100%" stop-color="#8f633e"/>
      </linearGradient>
      <linearGradient id="shaft" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fff8dc" stop-opacity="0.72"/><stop offset="100%" stop-color="#fff8dc" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect width="800" height="600" fill="url(#wall)"/>
    <!-- Window pane light projection -->
    <polygon points="60,40 310,40 520,440 160,440" fill="url(#shaft)"/>
    <g fill="#ffffff" opacity="0.35">
      <polygon points="95,70 205,70 265,215 130,215"/>
      <polygon points="222,70 325,70 385,215 282,215"/>
      <polygon points="140,235 274,235 332,375 182,375"/>
      <polygon points="292,235 405,235 462,375 348,375"/>
    </g>
    <!-- Oak studio desk -->
    <rect x="0" y="405" width="800" height="195" fill="url(#desk)"/>
    <rect x="0" y="405" width="800" height="10" fill="#deb487"/>
    <!-- Vintage film camera -->
    <rect x="275" y="348" width="136" height="82" rx="10" fill="#23262f"/>
    <rect x="275" y="348" width="136" height="24" rx="8" fill="#d4d8e2"/>
    <circle cx="348" cy="392" r="31" fill="#14171f" stroke="#c0c7d6" stroke-width="5"/>
    <circle cx="348" cy="392" r="15" fill="#2f4875"/>
    <circle cx="342" cy="386" r="4" fill="#93c5fd"/>
    <rect x="300" y="336" width="32" height="14" rx="3" fill="#b8becb"/>
    <!-- Ceramic pour-over coffee cup -->
    <rect x="495" y="365" width="62" height="64" rx="12" fill="#f3efe9" stroke="#d1c7ba" stroke-width="2"/>
    <path d="M557 380 Q582 380 582 397 Q582 415 557 415" fill="none" stroke="#e5ddd3" stroke-width="7"/>
    <path d="M518 352 Q524 332 515 315 M534 352 Q542 332 532 312" fill="none" stroke="#ffffff" stroke-width="3" opacity="0.65"/>
    <!-- Olive branch in terracotta vase -->
    <ellipse cx="662" cy="386" rx="32" ry="44" fill="#c46b4c"/>
    <path d="M662 342 Q650 245 612 185 M662 342 Q682 250 715 198" stroke="#5c6b4d" stroke-width="4" fill="none"/>
    <g fill="#6d8259">
      <ellipse cx="634" cy="252" rx="18" ry="8" transform="rotate(-35 634 252)"/>
      <ellipse cx="614" cy="212" rx="18" ry="8" transform="rotate(-25 614 212)"/>
      <ellipse cx="690" cy="258" rx="18" ry="8" transform="rotate(28 690 258)"/>
      <ellipse cx="708" cy="218" rx="18" ry="8" transform="rotate(22 708 218)"/>
    </g>
    <!-- Open linen sketchbook -->
    <polygon points="82,455 245,442 268,538 72,554" fill="#faf6ef" stroke="#d8cbb9" stroke-width="2"/>
    <line x1="165" y1="448" x2="174" y2="546" stroke="#d8cbb9" stroke-width="2"/>
  </svg>`,

  'stargazing-desert-camp': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
    <defs>
      <linearGradient id="cosmos" x1="0" y1="0" x2="0.2" y2="1">
        <stop offset="0%" stop-color="#050817"/><stop offset="55%" stop-color="#111d42"/><stop offset="100%" stop-color="#2a2442"/>
      </linearGradient>
      <linearGradient id="milky" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0%" stop-color="#818cf8" stop-opacity="0"/><stop offset="50%" stop-color="#c4b5fd" stop-opacity="0.34"/><stop offset="100%" stop-color="#93c5fd" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="tentGlow" cx="50%" cy="62%" r="48%">
        <stop offset="0%" stop-color="#ffca64" stop-opacity="0.95"/><stop offset="100%" stop-color="#ff8c42" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="800" height="500" fill="url(#cosmos)"/>
    <!-- Milky Way diagonal band -->
    <polygon points="40,420 260,420 760,0 510,0" fill="url(#milky)"/>
    <!-- Crisp starfield -->
    <g fill="#ffffff">
      <circle cx="90" cy="70" r="1.8"/><circle cx="150" cy="140" r="1.2"/><circle cx="215" cy="58" r="2.1"/><circle cx="310" cy="110" r="1.4"/>
      <circle cx="390" cy="65" r="2"/><circle cx="465" cy="145" r="1.5"/><circle cx="520" cy="82" r="2.2"/><circle cx="600" cy="48" r="1.6"/>
      <circle cx="685" cy="118" r="2"/><circle cx="740" cy="72" r="1.5"/><circle cx="280" cy="215" r="1.5"/><circle cx="560" cy="180" r="1.8"/>
      <circle cx="640" cy="210" r="1.3"/><circle cx="120" cy="235" r="1.4"/><circle cx="430" cy="230" r="1.2"/>
    </g>
    <!-- Red-rock desert mesas -->
    <polygon points="0,355 95,280 215,280 275,355 470,355 545,255 695,255 755,345 800,345 800,500 0,500" fill="#231626"/>
    <path d="M0 390 Q240 355 440 390 T800 378 L800 500 L0 500 Z" fill="#180f1c"/>
    <!-- Glowing expedition tent -->
    <circle cx="395" cy="395" r="88" fill="url(#tentGlow)"/>
    <polygon points="335,418 395,352 455,418" fill="#ffb84d"/>
    <polygon points="395,352 455,418 422,418" fill="#d97724"/>
    <polygon points="377,418 395,382 413,418" fill="#fff2c2"/>
  </svg>`,

  'harbor-fishing-boats': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
    <defs>
      <linearGradient id="morn" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#9ad4ec"/><stop offset="65%" stop-color="#f7dfc4"/><stop offset="100%" stop-color="#f7b994"/>
      </linearGradient>
      <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#3c8dad"/><stop offset="100%" stop-color="#174a66"/>
      </linearGradient>
    </defs>
    <rect width="800" height="310" fill="url(#morn)"/>
    <!-- Pastel Mediterranean cliff houses -->
    <path d="M0 190 Q180 120 355 210 L355 310 L0 310 Z" fill="#6b7f75"/>
    <rect x="35" y="185" width="56" height="92" fill="#f29e74"/>
    <rect x="92" y="162" width="64" height="115" fill="#f6d57a"/>
    <rect x="156" y="196" width="54" height="84" fill="#e57373"/>
    <rect x="210" y="210" width="60" height="72" fill="#f7efe5"/>
    <rect x="270" y="224" width="52" height="58" fill="#81c3d7"/>
    <!-- Harbor water -->
    <rect x="0" y="290" width="800" height="310" fill="url(#water)"/>
    <!-- Shimmer ripples -->
    <g fill="#f7dfc4" opacity="0.26">
      <rect x="40" y="320" width="240" height="8" rx="4"/><rect x="85" y="346" width="180" height="6" rx="3"/>
      <rect x="520" y="330" width="200" height="7" rx="3"/><rect x="460" y="368" width="160" height="5" rx="2"/>
    </g>
    <!-- Painted wooden fishing skiffs -->
    <g>
      <path d="M165 445 L330 445 L302 482 L192 482 Z" fill="#f4f1ea"/>
      <path d="M174 460 L321 460 L306 476 L188 476 Z" fill="#d94848"/>
      <line x1="250" y1="365" x2="250" y2="445" stroke="#4a3728" stroke-width="4"/>
      <path d="M430 468 L615 468 L585 508 L460 508 Z" fill="#f4f1ea"/>
      <path d="M440 484 L605 484 L588 502 L456 502 Z" fill="#2d7dd2"/>
      <line x1="522" y1="382" x2="522" y2="468" stroke="#4a3728" stroke-width="4"/>
    </g>
    <!-- Boat water reflections -->
    <rect x="195" y="494" width="102" height="10" rx="5" fill="#d94848" opacity="0.35"/>
    <rect x="465" y="520" width="115" height="11" rx="5" fill="#70b5f9" opacity="0.32"/>
  </svg>`,

  'nordic-fjord-mist': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#7c96ab"/><stop offset="65%" stop-color="#c7d5df"/><stop offset="100%" stop-color="#e5edf2"/>
      </linearGradient>
      <linearGradient id="fjord" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#536d82"/><stop offset="100%" stop-color="#223445"/>
      </linearGradient>
    </defs>
    <rect width="800" height="310" fill="url(#sky)"/>
    <polygon points="0,310 0,95 275,260 355,310" fill="#2b3d4f"/>
    <polygon points="800,310 800,72 510,255 425,310" fill="#223344"/>
    <polygon points="240,310 385,180 545,310" fill="#5e768a" opacity="0.65"/>
    <!-- Drifting low mist -->
    <ellipse cx="400" cy="245" rx="340" ry="34" fill="#f1f5f9" opacity="0.58"/>
    <!-- Mirror-still fjord -->
    <rect x="0" y="305" width="800" height="195" fill="url(#fjord)"/>
    <polygon points="0,305 275,345 0,485" fill="#182532" opacity="0.52"/>
    <polygon points="800,305 510,348 800,490" fill="#131f2b" opacity="0.55"/>
    <!-- Solitary red Norwegian boathouse -->
    <polygon points="150,290 176,272 202,290 202,315 150,315" fill="#b8322c"/>
    <rect x="168" y="296" width="14" height="19" fill="#f8fafc"/>
    <rect x="155" y="324" width="42" height="16" fill="#b8322c" opacity="0.32"/>
  </svg>`,

  'provence-lavender-sunset': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#5d4c8c"/><stop offset="52%" stop-color="#d47d7a"/><stop offset="100%" stop-color="#ffd58f"/>
      </linearGradient>
    </defs>
    <rect width="800" height="310" fill="url(#sky)"/>
    <circle cx="400" cy="260" r="56" fill="#fff2be" opacity="0.9"/>
    <!-- Distant hills -->
    <path d="M0 295 Q210 235 415 280 T800 265 L800 330 L0 330 Z" fill="#634d7a"/>
    <!-- Limestone farmhouse & cypress trees -->
    <rect x="372" y="248" width="54" height="34" fill="#ead8c0"/>
    <polygon points="366,248 399,232 432,248" fill="#b86b4b"/>
    <ellipse cx="352" cy="248" rx="7" ry="26" fill="#2a4035"/>
    <ellipse cx="445" cy="245" rx="8" ry="30" fill="#2a4035"/>
    <!-- Converging lavender rows -->
    <rect x="0" y="295" width="800" height="305" fill="#462b6b"/>
    <g stroke="#7c56b8" stroke-width="18" stroke-linecap="round">
      <line x1="395" y1="300" x2="-40" y2="600"/>
      <line x1="400" y1="300" x2="145" y2="600"/>
      <line x1="400" y1="300" x2="310" y2="600"/>
      <line x1="400" y1="300" x2="490" y2="600"/>
      <line x1="400" y1="300" x2="655" y2="600"/>
      <line x1="405" y1="300" x2="840" y2="600"/>
    </g>
    <g stroke="#a984e3" stroke-width="5" opacity="0.72">
      <line x1="400" y1="304" x2="145" y2="600"/>
      <line x1="400" y1="304" x2="310" y2="600"/>
      <line x1="400" y1="304" x2="490" y2="600"/>
      <line x1="400" y1="304" x2="655" y2="600"/>
    </g>
  </svg>`,

  'moroccan-courtyard-shadows': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 800">
    <defs>
      <linearGradient id="terra" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#e59773"/><stop offset="100%" stop-color="#b5593c"/>
      </linearGradient>
      <linearGradient id="pool" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1cb5b2"/><stop offset="100%" stop-color="#0e6e78"/>
      </linearGradient>
    </defs>
    <rect width="600" height="800" fill="url(#terra)"/>
    <!-- Sculpted diagonal sunlit shadow -->
    <polygon points="0,0 410,0 130,570 0,570" fill="#7d3524" opacity="0.45"/>
    <!-- Keyhole Moroccan archways -->
    <path d="M125 540 L125 270 Q125 145 300 108 Q475 145 475 270 L475 540 Z" fill="#2c6f8c"/>
    <path d="M168 540 L168 295 Q168 190 300 162 Q432 190 432 295 L432 540 Z" fill="#f4d7b8"/>
    <path d="M225 540 L225 360 Q225 280 300 262 Q375 280 375 360 L375 540 Z" fill="#8f3d29"/>
    <!-- Courtyard tile floor & turquoise plunge pool -->
    <rect x="0" y="540" width="600" height="260" fill="#e6c3a1"/>
    <polygon points="150,590 450,590 500,760 100,760" fill="url(#pool)" stroke="#f6e7d8" stroke-width="10"/>
    <!-- Floating citrus & ripple highlights -->
    <circle cx="240" cy="655" r="9" fill="#ff9f1c"/>
    <circle cx="358" cy="692" r="8" fill="#ffbf69"/>
    <ellipse cx="295" cy="672" rx="80" ry="6" fill="#99f6e4" opacity="0.36"/>
  </svg>`,

  'iceland-aurora-lagoon': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
    <defs>
      <linearGradient id="arctic" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#060c19"/><stop offset="65%" stop-color="#0d2238"/><stop offset="100%" stop-color="#132c3d"/>
      </linearGradient>
      <linearGradient id="aurora1" x1="0" y1="0" x2="1" y2="0.4">
        <stop offset="0%" stop-color="#22d3ee" stop-opacity="0"/><stop offset="35%" stop-color="#34d399" stop-opacity="0.82"/>
        <stop offset="70%" stop-color="#a78bfa" stop-opacity="0.65"/><stop offset="100%" stop-color="#34d399" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="lagoon" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#102738"/><stop offset="100%" stop-color="#07111a"/>
      </linearGradient>
    </defs>
    <rect width="800" height="315" fill="url(#arctic)"/>
    <!-- Aurora Borealis ribbons -->
    <path d="M40 215 Q190 70 365 145 T755 95 L755 185 Q575 245 365 215 T40 265 Z" fill="url(#aurora1)"/>
    <path d="M120 140 Q310 35 510 115 T780 65 L780 120 Q530 165 320 125 T120 190 Z" fill="url(#aurora1)" opacity="0.72"/>
    <!-- Stars -->
    <g fill="#e2f7ff" opacity="0.85">
      <circle cx="95" cy="52" r="1.6"/><circle cx="240" cy="45" r="1.4"/><circle cx="430" cy="36" r="2"/>
      <circle cx="615" cy="44" r="1.5"/><circle cx="715" cy="35" r="1.8"/>
    </g>
    <!-- Glacier ridge -->
    <polygon points="0,315 160,248 345,288 530,222 715,275 800,252 800,315" fill="#132232"/>
    <!-- Black-sand glacial lagoon -->
    <rect x="0" y="312" width="800" height="188" fill="url(#lagoon)"/>
    <!-- Aurora reflection -->
    <ellipse cx="395" cy="378" rx="260" ry="38" fill="#34d399" opacity="0.18"/>
    <!-- Floating glacial icebergs -->
    <polygon points="155,392 208,342 268,365 292,395" fill="#bae6fd"/>
    <polygon points="208,342 268,365 248,395 200,392" fill="#7dd3fc"/>
    <polygon points="512,418 575,350 645,380 672,422" fill="#e0f2fe"/>
    <polygon points="575,350 645,380 622,422 560,418" fill="#93c5fd"/>
  </svg>`,
};

const CACHE = new Map<string, string>();

export function getSceneArtworkUri(sceneKey: string): string {
  const existing = CACHE.get(sceneKey);
  if (existing) return existing;
  const key = (sceneKey in SCENE_SVGS ? sceneKey : 'kyoto-autumn-torii') as SceneKey;
  const uri = toSvgDataUri(SCENE_SVGS[key]);
  CACHE.set(sceneKey, uri);
  return uri;
}

export function getPersonAvatarUri(initials: string, bgColor: string, seed: string): string {
  const cacheKey = `avatar:${initials}:${bgColor}:${seed}`;
  const existing = CACHE.get(cacheKey);
  if (existing) return existing;
  const safeInitials = initials.slice(0, 2).toUpperCase();
  const accentRing =
    seed === 'hana'
      ? '#f472b6'
      : seed === 'kenji'
        ? '#60a5fa'
        : seed === 'maya'
          ? '#fbbf24'
          : seed === 'elena'
            ? '#34d399'
            : '#a78bfa';

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgColor}"/><stop offset="100%" stop-color="${accentRing}"/>
      </linearGradient>
    </defs>
    <rect width="120" height="120" rx="60" fill="url(#bg)"/>
    <circle cx="60" cy="44" r="19" fill="#ffffff" fill-opacity="0.28"/>
    <path d="M24 108 Q60 72 96 108" fill="#ffffff" fill-opacity="0.25"/>
    <text x="60" y="70" text-anchor="middle" font-family="-apple-system,Segoe UI,sans-serif" font-size="34" font-weight="700" fill="#ffffff">${safeInitials}</text>
  </svg>`;
  const uri = toSvgDataUri(svg);
  CACHE.set(cacheKey, uri);
  return uri;
}
