// فحص الأقسام المعدّلة قبل الحفظ. يعيد أول خطأ بالعربية، أو null.
import type { Content, Json } from './content';

type Row = Record<string, Json>;
const rows = (v: Json | undefined) => (Array.isArray(v) ? v : []) as Row[];
const s = (v: Json | undefined) => String(v ?? '').trim();
const isLink = (u: string) => !u || /^https:\/\//.test(u);

function modules(list: Row[], where: string): string | null {
  const ids = list.map((m) => s(m.id));
  for (const [i, m] of list.entries()) {
    const id = ids[i];
    if (!s(m.name)) return `${where}: اكتب اسم العنصر رقم ${i + 1}.`;
    if (!/^[a-z][a-z0-9_]*$/.test(id)) return `${where}، «${s(m.name)}»: الرقم المرجعي (id) بالإنكليزية ودون مسافات.`;
    if (ids.indexOf(id) !== i) return `${where}: الرقم المرجعي «${id}» مكرر.`;
    const need = (Array.isArray(m.requires) ? m.requires : []).find((r) => !ids.includes(String(r)));
    if (need !== undefined) return `${where}، «${s(m.name)}»: يحتاج عنصراً غير موجود «${need}».`;
  }
  return null;
}

const CHECK: Record<string, (v: Json | undefined) => string | null> = {
  work: (v) => {
    for (const [i, w] of rows(v).entries()) for (const k of ['media', 'poster', 'link']) {
      const u = s(w[k]);
      if (!isLink(u) && !/^(assets|demo)\//.test(u)) return `الأعمال، رقم ${i + 1}: الرابط يجب أن يبدأ بـ https://`;
    }
    return null;
  },
  contact: (v) => {
    const c = (v || {}) as { social?: Row; phones?: Json };
    for (const [k, u] of Object.entries(c.social || {})) if (!isLink(s(u))) return `رابط ${k} يجب أن يبدأ بـ https://`;
    const short = rows(c.phones).findIndex((p) => s(p.number) && s(p.number).replace(/\D/g, '').length < 7);
    return short >= 0 ? `رقم التواصل ${short + 1} قصير جداً.` : null;
  },
  builder: (v) => modules(rows((v as Row)?.modules), 'حاسبة الباقات'),
  plans: (v) => { const i = rows((v as Row)?.items).findIndex((p) => !s(p.name)); return i >= 0 ? `الباقات: اكتب اسم الباقة رقم ${i + 1}.` : null; },
  primecash: (v) => {
    const list = rows((v as Row)?.addons);
    const free = list.find((a) => !Array.isArray(a.kinds) || !a.kinds.length);
    const days = Number((((v as Row)?.trial || {}) as Row).days ?? 7);
    if (!Number.isInteger(days) || days < 1 || days > 30) return 'التجربة المجانية: عدد الأيام من 1 إلى 30.';
    const per = rows((v as Row)?.periods);
    for (const [i, p] of per.entries()) {
      const m = Number(p.months), off = Number(p.off ?? 0);
      if (!Number.isInteger(m) || m < 1 || m > 36) return `مدد الاشتراك: عدد الأشهر في المدة ${i + 1} من 1 إلى 36.`;
      if (per.findIndex((x) => Number(x.months) === m) !== i) return `مدد الاشتراك: مدة ${m} أشهر مكررة.`;
      if (!Number.isFinite(off) || off < 0 || off > 90) return `مدد الاشتراك: نسبة الخصم في المدة ${i + 1} من 0 إلى 90.`;
    }
    const ids = list.map((a) => s(a.id)), plans = rows((v as Row)?.plans);
    for (const [i, p] of plans.entries()) {
      const id = s(p.id), mods = (Array.isArray(p.modules) ? p.modules : []).map(String), name = s(p.name) || `رقم ${i + 1}`;
      if (!s(p.name)) return `باقات برايم كاش: اكتب اسم الباقة رقم ${i + 1}.`;
      if (!/^[a-z][a-z0-9_]*$/.test(id) || plans.findIndex((x) => s(x.id) === id) !== i) return `باقة «${name}»: الرقم المرجعي (id) بالإنكليزية ودون مسافات أو تكرار.`;
      if (!mods.length || !Array.isArray(p.kinds) || !p.kinds.length) return `باقة «${name}»: اختر الأدوات وأنواع النشاط.`;
      for (const m of mods) {
        const a = list[ids.indexOf(m)];
        if (!a) return `باقة «${name}»: أداة غير موجودة «${m}».`;
        const need = (Array.isArray(a.requires) ? a.requires : []).find((r) => !mods.includes(String(r)));
        if (need !== undefined) return `باقة «${name}»: «${s(a.name)}» تحتاج أيضاً «${s(list[ids.indexOf(String(need))]?.name) || need}».`;
        if (p.kinds.some((k) => !(Array.isArray(a.kinds) ? a.kinds : []).includes(k))) return `باقة «${name}»: «${s(a.name)}» غير متاحة لكل الأنواع المختارة.`;
      }
    }
    return modules(list, 'إضافات برايم كاش') || (free ? `إضافات برايم كاش، «${s(free.name)}»: اختر نوع نشاط واحداً على الأقل.` : null);
  },
};

export function validate(content: Content, keys: string[]): string | null {
  for (const k of keys) { const e = CHECK[k]?.(content[k]); if (e) return e; }
  return null;
}
