// الأرقام والتواريخ بتوقيت دمشق، والأعداد من حقول الكتابة
const TZ = 'Asia/Damascus';
export const fmtNum = (n: number) => new Intl.NumberFormat('en-US').format(n);
export const fmtDay = (d?: string | null) => (d ? new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: TZ, dateStyle: 'medium' }).format(new Date(d)) : '—');
export const fmtDateTime = (d: string) => new Intl.DateTimeFormat('ar-SY-u-nu-latn', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d));
export const digits = (v: unknown) => String(v ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '');
export const daysLeft = (d?: string | null) => (d ? Math.ceil((new Date(d).getTime() - Date.now()) / 864e5) : 0);

/** سعر أو عدد: يقبل الأرقام العربية والفاصلة العشرية. غير صالح = null */
export function parsePrice(v: string): number | null {
  const s = v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٫,،]/g, '.').replace(/\s/g, '');
  if (s === '') return 0;
  return /^\d{1,7}(\.\d{1,2})?$/.test(s) ? Number(s) : null;
}

/** مدة الاشتراك بالأشهر: «شهر»، «3 أشهر»، «سنة»، «سنتان» */
export const periodLabel = (m: number) => (m === 1 ? 'شهر' : m === 2 ? 'شهران' : m === 12 ? 'سنة' : m === 24 ? 'سنتان' : m <= 10 ? `${m} أشهر` : `${m} شهراً`);
