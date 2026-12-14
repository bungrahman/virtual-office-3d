// Daylight cycle for the island scene — a PURE function of the simulated
// office clock (minutes since midnight), with no three.js or React
// imports so it can be unit-checked outside the browser.
//
// Every visual channel (sky, sea, fog, sun colour/intensity, hemisphere
// fill, artificial-lamp level, exposure, clouds) is defined by keyframes
// across the 24h cycle and interpolated with a smoothstep between the
// surrounding keys, so pagi -> siang -> sore -> maghrib -> malam blends
// continuously instead of snapping per phase. The sun rides an east ->
// overhead -> west arc (sunrise ~05:55, sunset ~18:20, Batam-like); the
// moon rides the opposite night arc. The scene's single directional
// light follows whichever body is higher, so shadow direction and length
// sweep smoothly with the hour.

export interface DaylightState {
  /** Sky / fog colour (hex). */
  sky: number;
  /** Sea surface colour (hex). */
  sea: number;
  /** Cloud tint (hex) and opacity. */
  cloud: number;
  cloudOpacity: number;
  /** Directional (sun/moon) light colour and intensity before the
   *  elevation fade the scene applies. */
  dirColor: number;
  dirIntensity: number;
  /** Hemisphere fill colours and intensity. */
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  /** Artificial light level 0..1: street lamps, light pools, glowing
   *  panels, windows, headlights, beacon. 0 at noon, 1 at deep night. */
  lamp: number;
  /** Renderer tone-mapping exposure. */
  exposure: number;
  fogNear: number;
  fogFar: number;
  /** Unit direction TO the sun / moon, and sin(elevation) for each. */
  sunDir: { x: number; y: number; z: number };
  sunElev: number;
  moonDir: { x: number; y: number; z: number };
  moonElev: number;
  /** Whichever body currently lights the scene. */
  lightSource: "sun" | "moon";
  /** Blended key-light direction / colour / intensity for the scene's
   *  single directional light: crossfades sun -> moon around dusk (and
   *  back at dawn) so the shadow direction never flips in one step. */
  lightDir: { x: number; y: number; z: number };
  lightColor: number;
  lightIntensity: number;
  /** 0 = full sun, 1 = full moon. */
  moonBlend: number;
  /** Indonesian phase label for the current minute. */
  phase: string;
}

interface Key {
  m: number;
  sky: number;
  sea: number;
  cloud: number;
  cloudO: number;
  dir: number;
  dirI: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  lamp: number;
  exp: number;
  fogN: number;
  fogF: number;
}

// Keyframes: tengah malam -> subuh -> fajar -> pagi -> siang -> sore ->
// senja -> maghrib/dusk -> malam. Values chosen so every phase reads
// distinctly while the scene never goes pitch black at night (hemisphere
// fill + moonlight keep characters readable).
const KEYS: Key[] = [
  { m: 0,    sky: 0x132239, sea: 0x07242f, cloud: 0x546a8a, cloudO: 0.42, dir: 0x8fb4e8, dirI: 0.30, hemiSky: 0x2c4a73, hemiGround: 0x1a2921, hemiI: 0.40, lamp: 1.00, exp: 1.00, fogN: 95,  fogF: 195 },
  { m: 270,  sky: 0x18293f, sea: 0x082a35, cloud: 0x5d718c, cloudO: 0.48, dir: 0x8fb4e8, dirI: 0.27, hemiSky: 0x33517a, hemiGround: 0x1c2c24, hemiI: 0.40, lamp: 1.00, exp: 1.00, fogN: 78,  fogF: 172 },
  { m: 330,  sky: 0x546a94, sea: 0x0b3541, cloud: 0xc9b6a4, cloudO: 0.60, dir: 0xffb877, dirI: 0.38, hemiSky: 0x7e97b8, hemiGround: 0x2c3628, hemiI: 0.46, lamp: 0.92, exp: 1.01, fogN: 58,  fogF: 148 },
  { m: 375,  sky: 0x8fb4cf, sea: 0x0d4350, cloud: 0xf6d9b8, cloudO: 0.75, dir: 0xffc384, dirI: 0.85, hemiSky: 0xa9c6dc, hemiGround: 0x39543a, hemiI: 0.55, lamp: 0.55, exp: 1.04, fogN: 85,  fogF: 195 },
  { m: 450,  sky: 0x9fd4e8, sea: 0x0b505e, cloud: 0xfff1dc, cloudO: 0.88, dir: 0xffdfae, dirI: 1.35, hemiSky: 0xbddcf0, hemiGround: 0x4d7a56, hemiI: 0.66, lamp: 0.12, exp: 1.06, fogN: 122, fogF: 224 },
  { m: 750,  sky: 0x8ccfee, sea: 0x0c5f6e, cloud: 0xffffff, cloudO: 0.92, dir: 0xfff3de, dirI: 1.78, hemiSky: 0xcfeeff, hemiGround: 0x57a773, hemiI: 0.80, lamp: 0.00, exp: 1.09, fogN: 140, fogF: 242 },
  { m: 930,  sky: 0x95cfe8, sea: 0x0b5563, cloud: 0xfff6ea, cloudO: 0.90, dir: 0xffe9bd, dirI: 1.52, hemiSky: 0xc2e2f2, hemiGround: 0x527a58, hemiI: 0.74, lamp: 0.04, exp: 1.07, fogN: 132, fogF: 232 },
  { m: 1020, sky: 0xa9bfd9, sea: 0x0d4a57, cloud: 0xffd9ae, cloudO: 0.85, dir: 0xffbe78, dirI: 1.12, hemiSky: 0xbccadb, hemiGround: 0x4c6b4c, hemiI: 0.60, lamp: 0.28, exp: 1.05, fogN: 116, fogF: 216 },
  { m: 1070, sky: 0xe08a5e, sea: 0x17434e, cloud: 0xffab7a, cloudO: 0.80, dir: 0xff8f4d, dirI: 0.72, hemiSky: 0xd9a37e, hemiGround: 0x46543c, hemiI: 0.50, lamp: 0.62, exp: 1.03, fogN: 102, fogF: 202 },
  { m: 1115, sky: 0x59536e, sea: 0x0c323f, cloud: 0x8a7396, cloudO: 0.58, dir: 0xc99bb4, dirI: 0.30, hemiSky: 0x6a5f83, hemiGround: 0x2c362b, hemiI: 0.42, lamp: 0.95, exp: 1.01, fogN: 95,  fogF: 195 },
  { m: 1170, sky: 0x132239, sea: 0x07242f, cloud: 0x546a8a, cloudO: 0.42, dir: 0x8fb4e8, dirI: 0.30, hemiSky: 0x2c4a73, hemiGround: 0x1a2921, hemiI: 0.40, lamp: 1.00, exp: 1.00, fogN: 95,  fogF: 195 },
  { m: 1440, sky: 0x132239, sea: 0x07242f, cloud: 0x546a8a, cloudO: 0.42, dir: 0x8fb4e8, dirI: 0.30, hemiSky: 0x2c4a73, hemiGround: 0x1a2921, hemiI: 0.40, lamp: 1.00, exp: 1.00, fogN: 95,  fogF: 195 },
];

function hexLerp(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function phaseLabel(mins: number): string {
  if (mins < 270) return "Tengah malam";
  if (mins < 330) return "Subuh";
  if (mins < 375) return "Fajar";
  if (mins < 600) return "Pagi";
  if (mins < 900) return "Siang";
  if (mins < 1050) return "Sore";
  if (mins < 1125) return "Maghrib";
  return "Malam";
}

const SUNRISE = 355; // 05:55
const SUNSET = 1100; // 18:20
const MOONRISE = 1115; // 18:35
const MOONSET = 370; // 06:10 next morning

/** Full daylight state for a simulated minute of day (0..1439). */
export function daylightAt(minutes: number): DaylightState {
  const mins = ((minutes % 1440) + 1440) % 1440;
  let lo = KEYS[0] as Key;
  let hi = KEYS[KEYS.length - 1] as Key;
  for (let i = 0; i < KEYS.length - 1; i++) {
    const a = KEYS[i] as Key;
    const b = KEYS[i + 1] as Key;
    if (mins >= a.m && mins <= b.m) {
      lo = a;
      hi = b;
      break;
    }
  }
  const span = Math.max(1, hi.m - lo.m);
  const t = smooth(Math.min(1, Math.max(0, (mins - lo.m) / span)));
  const num = (a: number, b: number) => a + (b - a) * t;

  // Celestial arcs. Each body rises, crosses, and sets over its own
  // span, then travels the (invisible) under-horizon span at the
  // matching rate — piecewise, so the direction is continuous across
  // rise/set AND across midnight (a single-rate arc wraps with a
  // visible jump because the day and night spans differ).
  const arcTheta = (rise: number, spanUp: number): number => {
    const raw = (((mins - rise) % 1440) + 1440) % 1440;
    if (raw <= spanUp) return (Math.PI * raw) / spanUp;
    return Math.PI + (Math.PI * (raw - spanUp)) / (1440 - spanUp);
  };
  const sunTheta = arcTheta(SUNRISE, SUNSET - SUNRISE);
  const sunElev = Math.sin(sunTheta);
  const sunDir = {
    x: Math.cos(sunTheta),
    y: sunElev,
    z: 0.35,
  };
  const sunLen = Math.hypot(sunDir.x, sunDir.y, sunDir.z) || 1;
  sunDir.x /= sunLen;
  sunDir.y /= sunLen;
  sunDir.z /= sunLen;

  const moonTheta = arcTheta(MOONRISE, MOONSET + 1440 - MOONRISE);
  const moonElev = Math.sin(moonTheta);
  const moonDir = {
    x: Math.cos(moonTheta),
    y: moonElev,
    z: -0.3,
  };
  const moonLen = Math.hypot(moonDir.x, moonDir.y, moonDir.z) || 1;
  moonDir.x /= moonLen;
  moonDir.y /= moonLen;
  moonDir.z /= moonLen;

  // Key light handover: the direction follows whichever body is
  // higher, the COLOUR crossfades over a ±0.2 elevation band, and the
  // intensity DIPS toward zero while both bodies hug the horizon —
  // deep-twilight shadows genuinely wash out, so the direction handover
  // happens while the directional light contributes almost nothing and
  // no shadow flip is ever visible. (Lerping the direction vector
  // itself was rejected: sun-west and moon-east cancel through zero
  // and the normalized direction spins.)
  const dirI = num(lo.dirI, hi.dirI);
  const moonBlend = smooth(Math.min(1, Math.max(0, (moonElev - sunElev + 0.2) / 0.4)));
  const lightDir = moonElev > sunElev ? moonDir : sunDir;
  const lightColor = hexLerp(hexLerp(lo.dir, hi.dir, t), 0x8fb4e8, moonBlend);
  const elevFade = Math.min(1, Math.max(0.05, lightDir.y * 3 + 0.25));
  const crossDip =
    lightDir.y < 0.3
      ? Math.max(0.1, Math.min(1, Math.abs(sunElev - moonElev) / 0.12))
      : 1;
  const lightIntensity =
    (dirI + (Math.min(dirI, 0.34) - dirI) * moonBlend) * elevFade * crossDip;

  return {
    sky: hexLerp(lo.sky, hi.sky, t),
    sea: hexLerp(lo.sea, hi.sea, t),
    cloud: hexLerp(lo.cloud, hi.cloud, t),
    cloudOpacity: num(lo.cloudO, hi.cloudO),
    dirColor: hexLerp(lo.dir, hi.dir, t),
    dirIntensity: num(lo.dirI, hi.dirI),
    hemiSky: hexLerp(lo.hemiSky, hi.hemiSky, t),
    hemiGround: hexLerp(lo.hemiGround, hi.hemiGround, t),
    hemiIntensity: num(lo.hemiI, hi.hemiI),
    lamp: num(lo.lamp, hi.lamp),
    exposure: num(lo.exp, hi.exp),
    fogNear: num(lo.fogN, hi.fogN),
    fogFar: num(lo.fogF, hi.fogF),
    sunDir,
    sunElev,
    moonDir,
    moonElev,
    lightSource: moonBlend < 0.5 ? "sun" : "moon",
    lightDir,
    lightColor,
    lightIntensity,
    moonBlend,
    phase: phaseLabel(mins),
  };
}
