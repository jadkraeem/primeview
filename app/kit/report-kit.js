// =========================================================
// أدوات مشتركة للتقارير ولوحة المالك وتقرير الأصناف:
// التواريخ (توقيت دمشق)، الفترات الجاهزة، الرسوم (أعمدة وأشرطة)، وتنزيل CSV.
// =========================================================
import { esc, fmtNum } from '../core.js';

const TZ = 'Asia/Damascus';
/** تاريخ اليوم في دمشق: YYYY-MM-DD */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
export const addDays = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
export const fmtD = (d, opt = { day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: 'UTC', ...opt }).format(new Date(`${d}T12:00:00Z`));
/** رقم مختصر للرسوم: 1.5M، 250K */
export const short = (n) => (n >= 1e6 ? `${fmtNum(+(n / 1e6).toFixed(1))}M` : n >= 1e3 ? `${fmtNum(Math.round(n / 1e3))}K` : fmtNum(n));

export const RANGES = [['today', 'اليوم'], ['yesterday', 'أمس'], ['week', 'آخر 7 أيام'], ['month', 'هذا الشهر'], ['last-month', 'الشهر الماضي'], ['custom', 'فترة…']];
/** حدود فترة جاهزة: { from, to } */
export function rangeDates(k) {
  const t = today();
  if (k === 'today') return { from: t, to: t };
  if (k === 'yesterday') { const y = addDays(t, -1); return { from: y, to: y }; }
  if (k === 'week') return { from: addDays(t, -6), to: t };
  if (k === 'month') return { from: `${t.slice(0, 8)}01`, to: t };
  if (k === 'last-month') { const to = addDays(`${t.slice(0, 8)}01`, -1); return { from: `${to.slice(0, 8)}01`, to }; }
  return null;
}
/** عنوان الفترة: «الأربعاء 10 كانون الأول» أو «1 كانون الأول ← 10 كانون الأول 2026» */
export const rangeTitle = (from, to) => (from === to ? fmtD(from, { weekday: 'long', day: 'numeric', month: 'long' })
  : `${fmtD(from)} ← ${fmtD(to, { day: 'numeric', month: 'short', year: 'numeric' })}`);

/** نسبة التغيّر: { text, cls } أو null إذا لا توجد قيمة سابقة */
export function change(now, prev) {
  if (!prev) return now ? { text: 'جديد', cls: 'ok' } : null;
  const p = Math.round(((now - prev) / prev) * 100);
  return { text: `${p > 0 ? '▲' : p < 0 ? '▼' : '='} ${fmtNum(Math.abs(p))}٪`, cls: p > 0 ? 'ok' : p < 0 ? 'danger' : '' };
}

/** أعمدة رأسية: points = [{ value, label (تحت العمود), title (عند التمرير), top (فوق العمود) }] */
export function colChart(points) {
  const max = Math.max(...points.map((p) => p.value), 1);
  const step = Math.ceil(max / 4);
  const top = step * 4 || 1;
  return `<div class="ch-cols"><div class="ch-axis" aria-hidden="true">${[0, 1, 2, 3, 4].map((i) => `<span style="bottom:${i * 25}%">${esc(short(step * i))}</span>`).join('')}</div>
    <div class="ch-plot">${[1, 2, 3, 4].map((i) => `<i class="ch-grid" style="bottom:${i * 25 * 190 / 212}%"></i>`).join('')}
    ${points.map((p) => `<div class="ch-col" tabindex="0" title="${esc(p.title || '')}">
      <div class="ch-bar" style="height:${(p.value / top) * 190}px">${p.top ? `<b class="num">${esc(p.top)}</b>` : ''}</div>
      <small>${esc(p.label || '')}</small></div>`).join('')}</div></div>`;
}

/** أشرطة أفقية: list = [{ label, value, text }] */
export function bars(list, cls = '') {
  const max = Math.max(...list.map((x) => x.value), 1);
  return `<ul class="ch-bars">${list.map((x) => `<li tabindex="0"><span class="ch-label">${esc(x.label)}</span>
    <span class="ch-track"><span class="ch-fill ${cls}" style="width:${Math.max((x.value / max) * 100, x.value ? 2 : 0)}%"></span></span>
    <span class="ch-value num">${esc(x.text)}</span></li>`).join('')}</ul>`;
}

/** تنزيل جدول كملف CSV يفتح في Excel (مع BOM حتى تظهر العربية صحيحة) */
export function downloadCSV(name, rows) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob([`﻿${rows.map((r) => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${name}.csv` });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
