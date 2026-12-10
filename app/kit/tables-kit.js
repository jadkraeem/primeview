// =========================================================
// أسماء الطاولات: «طاولة ٣ — الشرفة». مشترك بين كل الشاشات.
// الخادم يرسل table_label مع كل طلب ونداء، وقائمة table_list (المسمّاة والموقوفة) مع الإعدادات.
// =========================================================
const names = new Map();
const off = new Set();

/** تحديث القائمة من الإعدادات (orders_board → settings.table_list) */
export function setTables(list) {
  names.clear(); off.clear();
  for (const t of list || []) {
    if (t.label) names.set(Number(t.no), t.label);
    if (t.active === false) off.add(Number(t.no));
  }
}
export const tableLabel = (no) => names.get(Number(no)) || '';
export const tableOff = (no) => off.has(Number(no));

/** «طاولة ٣» أو «طاولة ٣ — الشرفة». label من الخادم يتقدّم على القائمة المحلية */
export function tableText(no, label) {
  const l = label ?? tableLabel(no);
  return `طاولة ${no}${l ? ` — ${l}` : ''}`;
}
