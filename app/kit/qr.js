// =========================================================
// أكواد QR: الرسم، بطاقة للطباعة (اسم المقهى + الكود + جملة)، والطباعة ٤ بالصفحة
// (بتحتاج vendor/qrcode.js محمّلة بالصفحة)
// =========================================================
import { $$ } from '../core.js';

export function qrMatrix(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text, 'Byte'); qr.make();
  return qr;
}
export function drawQr(ctx, qr, x, y, size) {
  const n = qr.getModuleCount(), cell = size / (n + 8), off = cell * 4;   // هامش 4 خانات (معيار المسح)
  ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, size, size);
  ctx.fillStyle = '#111111';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) ctx.fillRect(Math.floor(x + off + c * cell), Math.floor(y + off + r * cell), Math.ceil(cell), Math.ceil(cell));
  }
}
/** بطاقة 1200×1600: اسم المقهى، جملة، الكود، وشارة كبيرة اختيارية (رقم الطاولة) */
export async function qrCard(cafe, url, { line = 'امسح الرمز لعرض المنيو', badge = '', sub = '' } = {}) {
  await document.fonts?.ready;
  const W = 1200, H = 1600, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = cafe.brand_color; ctx.fillRect(0, 0, W, 26);
  ctx.direction = 'rtl'; ctx.textAlign = 'center'; ctx.fillStyle = '#14201f';
  let fs = 92;
  const head = (s) => `800 ${s}px "Cairo", sans-serif`;
  ctx.font = head(fs);
  while (ctx.measureText(cafe.name).width > W - 140 && fs > 40) { fs -= 4; ctx.font = head(fs); }
  ctx.fillText(cafe.name, W / 2, 170);
  ctx.font = '600 50px "Cairo", sans-serif'; ctx.fillStyle = '#4a5250';
  ctx.fillText(line, W / 2, 260);
  const top = badge ? 300 : 340;
  drawQr(ctx, qrMatrix(url), 175, top, 850);
  if (badge) {
    ctx.fillStyle = cafe.brand_color;
    ctx.beginPath(); ctx.roundRect(300, 1190, 600, 170, 85); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = '900 96px "Cairo", sans-serif';
    ctx.fillText(badge, W / 2, 1308);
    if (sub) {   // اسم الطاولة تحت الرقم
      let ss = 60;
      const subFont = (s) => `800 ${s}px "Cairo", sans-serif`;
      ctx.font = subFont(ss);
      while (ctx.measureText(sub).width > W - 160 && ss > 30) { ss -= 4; ctx.font = subFont(ss); }
      ctx.fillStyle = cafe.brand_color;
      ctx.fillText(sub, W / 2, 1450);
    }
  }
  ctx.font = '600 30px "Cairo", sans-serif'; ctx.fillStyle = '#8a8f8b';
  ctx.fillText('PrimeView · برايم فيو', W / 2, 1530);
  return cv;
}
/** طباعة بطاقات (٤ بالصفحة) عبر #printSheet */
export async function printCards(canvases) {
  const sheet = document.getElementById('printSheet');
  sheet.innerHTML = canvases.map((c) => `<img src="${c.toDataURL('image/png')}" alt="">`).join('');
  await Promise.all($$('#printSheet img').map((i) => i.decode().catch(() => {})));
  window.print();
}
export function downloadCanvas(cv, name) {
  cv.toBlob((b) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}
