// =========================================================
// مظهر الشريط المائل في المنيو (مشترك بين منيو الزبون وأداة «العروض والفعاليات»،
// حتى تطابق المعاينة المنيو تماماً). مأخوذ من تصميم ديلي دوز.
// الإعدادات: tape_speed 1..10 · tape_color #rrggbb أو null (لون المقهى) · tape_bright -30..30 · tape_glow 0..100
// =========================================================
export const TAPE_DEFAULT = { tape_speed: 4, tape_color: null, tape_bright: 0, tape_glow: 0 };
const PX_PER_SEC = [22, 32, 44, 55, 68, 82, 98, 118, 142, 170];
export const TAPE_PRESETS = [
  ['زمردي', '#064e3b'], ['زمردي غامق', '#032e24'], ['ذهبي', '#c9a45c'], ['بترولي', '#0a5560'], ['كحلي', '#12335c'],
  ['بنفسجي', '#3d2163'], ['عنّابي', '#5c1a2c'], ['بني قهوة', '#4b2a16'], ['زيتي', '#43500f'], ['فحمي', '#1f2326'],
];

const num = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
export function tapeClean(s) {
  s = s || {};
  return {
    tape_speed: num(s.tape_speed, 1, 10, TAPE_DEFAULT.tape_speed),
    tape_color: /^#[0-9a-f]{6}$/i.test(s.tape_color || '') ? s.tape_color.toLowerCase() : null,
    tape_bright: num(s.tape_bright, -30, 30, 0),
    tape_glow: num(s.tape_glow, 0, 100, 0),
  };
}
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const lum = (c) => { const f = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]; };

/** base = لون المقهى عندما لا يختار المقهى لوناً للشريط */
export function tapeColors(s, base = '#064e3b') {
  s = tapeClean(s);
  const c = rgb(s.tape_color || base), b = s.tape_bright / 100;
  const bg = b >= 0 ? mix(c, [255, 255, 255], b) : mix(c, [0, 0, 0], -b);
  const l = lum(bg);
  // نص غامق على الألوان الفاتحة، وكريمي على الغامقة (الأعلى تبايناً)
  const dark = (l + 0.05) / (lum(rgb('#032e24')) + 0.05) > (lum(rgb('#f7f1e7')) + 0.05) / (l + 0.05);
  const g = s.tape_glow / 100, light = mix(bg, [255, 255, 255], 0.28);
  return {
    bg: `rgb(${bg.join(',')})`,
    text: dark ? '#032e24' : '#f7f1e7',
    star: dark ? '#032e24' : '#e0bd7c',
    shadow: g ? `0 0 ${Math.round(10 + g * 26)}px ${Math.round(g * 6)}px rgba(${light.join(',')},${(0.25 + g * 0.6).toFixed(2)})` : 'none',
  };
}
/** سرعة ثابتة بالبكسل في الثانية مهما كان طول النص (الحركة تقطع نصف عرض المسار) */
export function tapeSpeed(track, level) {
  const half = track.scrollWidth / 2;
  if (!half) return;
  track.style.setProperty('--dur', `${(half / PX_PER_SEC[num(level, 1, 10, 4) - 1]).toFixed(1)}s`);
}
export function tapeApply(tape, track, s, base) {
  s = tapeClean(s);
  const c = tapeColors(s, base);
  tape.style.background = c.bg; tape.style.boxShadow = c.shadow;
  tape.style.setProperty('--tape-text', c.text); tape.style.setProperty('--tape-star', c.star);
  tapeSpeed(track, s.tape_speed);
}
/** نصوص الشريط من العروض والفعاليات (أو الافتراضي إذا لا يوجد شيء) */
export function tapeWords(list, fallback) {
  const day = (d) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`));
  const words = (list || []).map((t) => [t.text, t.sub, t.day ? day(t.day) : ''].filter(Boolean).join(' · ')).filter(Boolean);
  return words.length ? words : fallback;
}
