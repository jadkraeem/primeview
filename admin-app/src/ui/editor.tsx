// =========================================================
// محرّر الأقسام: كل حقل له مسار داخل المحتوى. القوائم بطاقات مطويّة تُفتح للتعديل،
// مع ترتيب وحذف وإضافة. لا شيء يُحفظ قبل الضغط على «حفظ» في الشريط السفلي.
// =========================================================
import { useId, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, CirclePlus, Trash2, Upload } from 'lucide-react';
import { MEDIA_BUCKET } from '../lib/config';
import { sb } from '../lib/supabase';
import { parsePrice } from '../lib/format';
import { getAt, useContent, type Json, type Path } from '../lib/content';
import { useDialogs } from './dialog';
import { useToast } from './toast';

export type Field = {
  k: string | string[]; label: string; hint?: string; wide?: boolean;
} & ({ type?: 'text' | 'textarea' | 'url' | 'tel' | 'email' | 'id' | 'number' | 'lines' | 'check' } | { type: 'media'; accept: string } | { type: 'options'; options: Array<[string, string]> });
export interface ListDef { title?: string; label: (i: Record<string, Json>) => string; sub?: (i: Record<string, Json>) => string; blank: Record<string, Json>; fields: Field[]; add: string }

const pathOf = (f: Field) => (Array.isArray(f.k) ? f.k : [f.k]);
const str = (v: Json | undefined) => (v == null ? '' : String(v));

/** سعر أو عدد: النص يبقى كما يكتبه المدير، ويُحفظ العدد فقط إن كان صالحاً */
function NumberInput({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const [raw, setRaw] = useState<string | null>(null);
  const bad = raw !== null && parsePrice(raw) === null;
  return (
    <input className={`input${bad ? ' is-bad' : ''}`} inputMode="decimal" dir="ltr" aria-invalid={bad} value={raw ?? String(value ?? 0)}
      onChange={(e) => { setRaw(e.target.value); const n = parsePrice(e.target.value); if (n !== null) onChange(n); }} onBlur={() => setRaw(null)} />
  );
}

const mediaSrc = (v: string) => (/^https?:/.test(v) ? v : `/primeview/${v}`);
function MediaInput({ value, accept, folder, onChange }: { value: string; accept: string; folder: string; onChange: (v: string) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function upload(file?: File) {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { toast('الملف أكبر من 50 ميغابايت. صغّره وحاول مرة أخرى.', true); return; }
    setBusy(true);
    const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
    const name = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 6)}.${ext}`;
    const { error } = await sb.storage.from(MEDIA_BUCKET).upload(name, file, { cacheControl: '31536000', contentType: file.type });
    setBusy(false);
    if (error) { toast('تعذّر رفع الملف. تأكد من نوعه ومن الإنترنت ثم حاول مرة أخرى.', true); return; }
    onChange(sb.storage.from(MEDIA_BUCKET).getPublicUrl(name).data.publicUrl);
    toast('رُفع الملف. اضغط «حفظ» ليظهر على الموقع.');
  }
  return (
    <div className="media-field">
      <div className="media-row">
        <input className="input" dir="ltr" placeholder="https://…" value={value} onChange={(e) => onChange(e.target.value)} />
        <label className={`btn btn-sm${busy ? ' is-busy' : ''}`}><Upload size={15} /> {busy ? 'جارٍ الرفع…' : 'رفع ملف'}
          <input className="sr-only" type="file" accept={accept} disabled={busy} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
      </div>
      {value && (/\.(mp4|webm)(\?|$)/i.test(value)
        ? <video className="media-preview" src={mediaSrc(value)} muted loop autoPlay playsInline />
        : <img className="media-preview" src={mediaSrc(value)} alt="" />)}
    </div>
  );
}

function FieldInput({ f, base }: { f: Field; base: Path }) {
  const { content, set } = useContent();
  const id = useId();
  const path = [...base, ...pathOf(f)];
  const v = getAt(content!, path);
  const put = (x: Json) => set(path, x);
  const type = f.type || 'text';
  if (type === 'check') {
    return <label className="check"><input type="checkbox" checked={!!v} onChange={(e) => put(e.target.checked)} /> {f.label}</label>;
  }
  if (f.type === 'options') {
    const on = Array.isArray(v) ? v.map(String) : [];
    return (
      <fieldset className={`field opts${f.wide ? ' is-wide' : ''}`}><legend>{f.label}</legend>
        <div className="chips">{f.options.map(([k, l]) => (
          <button key={k} type="button" className={`chip${on.includes(k) ? ' is-on' : ''}`} aria-pressed={on.includes(k)} onClick={() => put(on.includes(k) ? on.filter((x) => x !== k) : [...on, k])}>{l}</button>
        ))}</div>{f.hint && <small className="muted">{f.hint}</small>}
      </fieldset>
    );
  }
  let input: ReactNode;
  if (type === 'textarea') input = <textarea id={id} className="input textarea" rows={3} value={str(v)} onChange={(e) => put(e.target.value)} />;
  else if (type === 'lines') input = <LinesInput id={id} value={Array.isArray(v) ? v.map(String) : []} onChange={put} />;
  else if (type === 'number') input = <NumberInput value={Number(v) || 0} onChange={put} />;
  else if (f.type === 'media') input = <MediaInput value={str(v)} accept={f.accept} folder={String(base[0])} onChange={put} />;
  else input = <input id={id} className="input" type={type === 'tel' || type === 'email' ? type : 'text'} dir={type === 'text' ? undefined : 'ltr'} value={str(v)} onChange={(e) => put(e.target.value)} />;
  return (
    <div className={`field${f.wide ? ' is-wide' : ''}`}>
      <label htmlFor={id}>{f.label}</label>{input}{f.hint && <small className="muted">{f.hint}</small>}
    </div>
  );
}
/** قائمة نصوص، كل نص في سطر. الأسطر الفارغة تبقى أثناء الكتابة وتُحذف عند الخروج من الحقل */
function LinesInput({ id, value, onChange }: { id: string; value: string[]; onChange: (v: string[]) => void }) {
  const [raw, setRaw] = useState<string | null>(null);
  return (
    <textarea id={id} className="input textarea" rows={Math.min(8, Math.max(3, value.length + 1))} value={raw ?? value.join('\n')}
      onChange={(e) => { setRaw(e.target.value); onChange(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean)); }} onBlur={() => setRaw(null)} />
  );
}

export function Fields({ base, fields }: { base: Path; fields: Field[] }) {
  return <div className="fields">{fields.map((f) => <FieldInput key={pathOf(f).join('.')} f={f} base={base} />)}</div>;
}

export function ListEditor({ path, def }: { path: Path; def: ListDef }) {
  const { content, set } = useContent();
  const dialogs = useDialogs();
  const [open, setOpen] = useState<number | null>(null);
  const list = (getAt(content!, path) || []) as Array<Record<string, Json>>;
  const move = (i: number, to: number) => {
    const a = [...list]; [a[i], a[to]] = [a[to], a[i]];
    set(path, a);
    if (open === i) setOpen(to); else if (open === to) setOpen(i);
  };
  return (
    <div className="list-ed">
      {def.title && <h3>{def.title}</h3>}
      {!list.length && <p className="empty">القائمة فارغة.</p>}
      {list.map((it, i) => {
        const on = open === i, sub = def.sub?.(it);
        return (
          <article key={i} className={`card item${on ? ' is-open' : ''}`}>
            <div className="item-head">
              <button className="item-title" type="button" aria-expanded={on} onClick={() => setOpen(on ? null : i)}>
                <ChevronDown size={18} aria-hidden /><span><b>{def.label(it) || 'عنصر جديد'}</b>{sub && <small className="muted">{sub}</small>}</span>
              </button>
              <button className="icon-btn icon-btn-sm" type="button" aria-label="نقل إلى الأعلى" disabled={i === 0} onClick={() => move(i, i - 1)}><ArrowUp size={16} /></button>
              <button className="icon-btn icon-btn-sm" type="button" aria-label="نقل إلى الأسفل" disabled={i === list.length - 1} onClick={() => move(i, i + 1)}><ArrowDown size={16} /></button>
              <button className="icon-btn icon-btn-sm is-del" type="button" aria-label="حذف" onClick={async () => {
                if (!await dialogs.confirm(`حذف «${def.label(it) || 'هذا العنصر'}»؟ لا يختفي فعلياً قبل الضغط على «حفظ».`, { ok: 'حذف' })) return;
                set(path, list.filter((_, n) => n !== i)); setOpen(null);
              }}><Trash2 size={16} /></button>
            </div>
            {on && <div className="item-body"><Fields base={[...path, i]} fields={def.fields} /></div>}
          </article>
        );
      })}
      <button className="btn add-item" type="button" onClick={() => { set(path, [...list, structuredClone(def.blank)]); setOpen(list.length); }}><CirclePlus size={18} /> {def.add}</button>
    </div>
  );
}

export function Panel({ title, hint, children }: { title?: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <section className="card ed-panel">
      {title && <h3>{title}</h3>}{hint && <p className="muted small">{hint}</p>}
      {children}
    </section>
  );
}
