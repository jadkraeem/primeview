// =========================================================
// محتوى الموقع وإعدادات برايم كاش (صف واحد في pv_content).
// القراءة: المحفوظ فوق الافتراضي. الحفظ: نقرأ أحدث نسخة من القاعدة ونبدّل الأقسام التي عُدّلت فقط،
// فلا يضيع قسم عُدّل من جهاز آخر ولا مفتاح لا تعرفه هذه اللوحة.
// =========================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DEFAULT_CONTENT, withPlanModules } from '../../../js/content.js';
import { mergeContent } from '../../../js/config.js';
import { errText, sb } from './supabase';
import { validate } from './validate';

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
export type Content = Record<string, Json>;
export type Path = Array<string | number>;

export interface Module { id: string; name: string; group: string; max?: number; monthly: number; setup: number }

export const SECTION_LABEL: Record<string, string> = {
  brand: 'الواجهة الأولى', stats: 'الأرقام', services: 'الخدمات', work: 'الأعمال', plans: 'الباقات', builder: 'حاسبة الباقات',
  extras: 'الإضافات', why: 'لماذا PrimeView', steps: 'خطوات العمل', testimonials: 'آراء العملاء', contact: 'التواصل', primecash: 'برايم كاش',
};

export const getAt = (o: Json | undefined, path: Path): Json | undefined => path.reduce<Json | undefined>((x, k) => (x == null || typeof x !== 'object' ? undefined : (x as Record<string, Json>)[k as string]), o);
/** نسخة جديدة مع قيمة مختلفة في المسار (دون تعديل الأصل) */
export function setAt<T extends Json>(o: T, path: Path, v: Json): T {
  if (!path.length) return v as T;
  const [k, ...rest] = path;
  const cur = (o && typeof o === 'object' ? o : typeof k === 'number' ? [] : {}) as Record<string, Json>;
  const next = setAt(cur[k as string] as Json, rest, v);
  if (Array.isArray(cur)) { const a = [...cur]; a[k as number] = next; return a as unknown as T; }
  return { ...cur, [k]: next } as T;
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** مقارنة لا تتأثر بترتيب المفاتيح (القاعدة تعيد ترتيبها) */
const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, norm(x)])) : v);
const sameDeep = (a: unknown, b: unknown) => same(norm(a), norm(b));

interface Value {
  content: Content | null;
  error: string;
  dirty: string[];
  saving: boolean;
  set: (path: Path, v: Json) => void;
  reload: () => Promise<void>;
  discard: () => void;
  /** يعيد رسالة خطأ، أو null عند النجاح. conflict يُسأل عند تغيّر القسم من جهاز آخر */
  save: (conflict: (names: string) => Promise<boolean>) => Promise<string | null>;
  modules: Module[];
}
const Ctx = createContext<Value | null>(null);

async function fetchRaw(): Promise<Content> {
  const { data, error } = await sb.from('pv_content').select('data').eq('id', 1).maybeSingle();
  if (error) throw error;
  return (data?.data || {}) as Content;
}
const shown = (raw: Content) => withPlanModules(mergeContent(DEFAULT_CONTENT, structuredClone(raw))) as unknown as Content;

export function ContentProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<Content | null>(null);
  const [saved, setSaved] = useState<Content | null>(null);
  const raw = useRef<Content>({});   // كما هو في القاعدة عند آخر قراءة
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const reload = useCallback(async () => {
    setError('');
    try {
      raw.current = await fetchRaw();
      const s = shown(raw.current);
      setSaved(s); setDraft(s);
    } catch (e) { setError(errText(e)); }
  }, []);
  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => { reload(); }, [reload]);

  const dirty = useMemo(() => (draft && saved ? Object.keys(draft).filter((k) => draft[k] !== saved[k] && !same(draft[k], saved[k])) : []), [draft, saved]);
  useEffect(() => {
    if (!dirty.length) return;
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [dirty.length]);

  const set = useCallback((path: Path, v: Json) => setDraft((d) => (d ? setAt(d, path, v) : d)), []);
  const discard = useCallback(() => setDraft(saved), [saved]);

  const save = useCallback(async (conflict: (names: string) => Promise<boolean>) => {
    if (!draft || !dirty.length) return null;
    const bad = validate(draft, dirty);
    if (bad) return bad;
    setSaving(true);
    try {
      const latest = await fetchRaw();
      const clash = dirty.filter((k) => !sameDeep(latest[k], raw.current[k]) && !sameDeep(latest[k], draft[k]));
      if (clash.length && !await conflict(clash.map((k) => SECTION_LABEL[k] || k).join('، '))) return 'لم يُحفظ. حدّث الصفحة لترى النسخة الأحدث.';
      const next: Content = { ...latest };
      dirty.forEach((k) => { next[k] = draft[k]; });
      const { data, error: e } = await sb.from('pv_content').update({ data: next }).eq('id', 1).select('updated_at');
      if (e) return errText(e);
      if (!data?.length) return 'لم يُحفظ: انتهت جلسة الإدارة. سجّل الدخول من جديد.';
      raw.current = next;
      // نبقي ما كُتب أثناء الحفظ: المحفوظ يتحدّث، والمسودة لا تُستبدل إلا في الأقسام غير المعدّلة
      const s = shown(next);
      setSaved(s);
      setDraft((d) => (d ? { ...s, ...Object.fromEntries(dirty.map((k) => [k, same(d[k], draft[k]) ? s[k] : d[k]])) } : s));
      return null;
    } catch (e) { return errText(e); } finally { setSaving(false); }
  }, [draft, dirty]);

  const modules = useMemo(() => {
    const seen = new Set<string>(), all = [...((getAt(draft || {}, ['primecash', 'addons']) || []) as unknown as Module[]), ...((getAt(draft || {}, ['builder', 'modules']) || []) as unknown as Module[])];
    return all.filter((m) => m?.id && !seen.has(m.id) && seen.add(m.id));
  }, [draft]);

  return <Ctx.Provider value={{ content: draft, error, dirty, saving, set, reload, discard, save, modules }}>{children}</Ctx.Provider>;
}
export function useContent() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useContent خارج ContentProvider');
  return v;
}
