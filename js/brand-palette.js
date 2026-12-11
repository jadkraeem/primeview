// =========================================================
// ألوان أدوات المقهى بتصميم ديلي دوز، مشتقّة من لون هوية المقهى
// ديلي دوز = زمردي غامق (الخلفية والقائمة) + ذهبي (المميّز). هون منحافظ على نفس
// درجات الغمق والفتح، ومنبدّل «الزمردي» بلون المقهى. الذهبي ثابت (توقيع التصميم).
// =========================================================

export function hexToHsl(hex) {
  const n = parseInt(String(hex || '#0e9f6e').replace('#', ''), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

const hsl = (h, s, l, a) => (a == null ? `hsl(${h} ${s}% ${l}%)` : `hsl(${h} ${s}% ${l}% / ${a})`);

/** درجات الهوية: نفس نسب ديلي دوز (#032e24 / #064e3b / #0b6b51) */
export function brandShades(hex) {
  const { h, s } = hexToHsl(hex);
  const S = Math.min(90, Math.max(22, s));   // لون رمادي تقريباً: منعطيه شوية لون حتى ما يطلع باهت
  return {
    h, S,
    deep: hsl(h, S, 6.5), bg2: hsl(h, S, 9), dark: hsl(h, S, 10), card: hsl(h, S, 11), card2: hsl(h, S, 14),
    main: hsl(h, S, 16.5), main2: hsl(h, S, 23), line: hsl(h, Math.round(S * 0.65), 20),
    muted: hsl(h, 14, 70), ink: hsl(h, Math.min(S, 42), 16),
  };
}

/** متغيرات أدوات المقهى (theme.css تبع ديلي دوز) للوضعين */
export function toolsCSS(hex) {
  const c = brandShades(hex);
  return `:root{--bg:${c.deep};--bg-2:${c.bg2};--card:${c.card};--card-2:${c.card2};--line:${c.line};--muted:${c.muted};
--side-bg:${c.dark};--side-hover:${c.main};}
:root[data-theme="light"]{--text:${c.ink};--gold:${c.main};--gold-2:${c.main2};--gold-soft:${hsl(c.h, c.S, 16.5, 0.1)};--side-bg:${c.dark};--side-hover:${c.main};}
:root[data-theme="light"] .badge-gold{color:${c.main};}`;
}

/** متغيرات منيو الزبون (menu.css تبع ديلي دوز) */
export function menuVars(hex) {
  const c = brandShades(hex);
  // درجات فاتحة من اللون نفسه: يستعملها المتجر ومحل الورد (واجهة فاتحة) بدل الزمردي الغامق
  const S = Math.min(c.S, 62);
  return { '--dark': c.dark, '--deep': c.dark, '--green': c.main, '--green-2': c.main2, '--text': c.ink,
    '--tint': hsl(c.h, S, 96.5), '--tint-2': hsl(c.h, S, 92), '--soft': hsl(c.h, Math.min(c.S, 70), 64), '--tint-line': hsl(c.h, S, 84),
    // لون التمييز في الواجهات الفاتحة: أوضح من الزمردي الغامق، وتباينه مع الأبيض أعلى من 4.5
    '--acc': hsl(c.h, Math.min(c.S, 72), 36), '--acc-2': hsl(c.h, Math.min(c.S, 72), 29) };
}
