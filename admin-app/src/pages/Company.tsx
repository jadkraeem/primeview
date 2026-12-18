// =========================================================
// قسم «الشركة»: محتوى موقع PrimeView. كل صفحة وصف للحقول فقط، والمحرّر المشترك يرسمها.
// =========================================================
import { useContent } from '../lib/content';
import { Fields, ListEditor, Panel, type Field, type ListDef } from '../ui/editor';
import { PageHead } from '../ui/kit';
import { Spinner } from '../ui/states';
import type { ReactNode } from 'react';

const s = (v: unknown) => String(v ?? '');
const ICON_HINT = 'رمز واحد مثل 🌐، ويتحوّل في الموقع إلى أيقونة خطّية بلون الشركة';

/** ننتظر المحتوى مرة واحدة هنا بدل كل حقل */
export function Ready({ children }: { children: ReactNode }) {
  const { content, error } = useContent();
  if (!content) return error ? null : <Spinner />;
  return <>{children}</>;
}

export function HomeSection() {
  return (
    <Ready>
      <PageHead title="الواجهة الأولى" sub="أول ما يراه الزائر عند فتح موقع الشركة." />
      <Panel title="العنوان والوصف">
        <Fields base={['brand']} fields={[
          { k: 'tagline', label: 'العنوان الكبير', wide: true },
          { k: 'sub', label: 'الوصف تحت العنوان', type: 'textarea', wide: true },
          { k: 'words', label: 'الكلمات المتبدّلة بعد «نبني لك»', type: 'lines', wide: true, hint: 'كل كلمة في سطر' },
        ]} />
      </Panel>
      <ListEditor path={['stats']} def={{
        title: 'الأرقام', add: 'إضافة رقم', label: (i) => s(i.label), sub: (i) => `${s(i.value)}${s(i.suffix)}`, blank: { value: 0, suffix: '', label: '' },
        fields: [{ k: 'value', label: 'الرقم', type: 'number' }, { k: 'suffix', label: 'بعد الرقم', hint: 'مثل % أو +' }, { k: 'label', label: 'الوصف', wide: true }],
      }} />
    </Ready>
  );
}

const iconCard = (title: string | undefined, add: string): ListDef => ({
  title, add, label: (i) => s(i.title), sub: (i) => s(i.text), blank: { icon: '⭐', title: '', text: '' },
  fields: [{ k: 'title', label: 'العنوان' }, { k: 'icon', label: 'الأيقونة', hint: ICON_HINT }, { k: 'text', label: 'الوصف', type: 'textarea', wide: true }],
});
export function Services() {
  return <Ready><PageHead title="الخدمات" sub="ما تقدّمه الشركة: تصميم المواقع والتطبيقات والأنظمة والهوية." /><ListEditor path={['services']} def={iconCard(undefined, 'إضافة خدمة')} /></Ready>;
}

export function Work() {
  return (
    <Ready>
      <PageHead title="الأعمال" sub="ارفع فيديو قصيراً (mp4) أو صورة لكل عمل. الفيديو يعمل وحده دون صوت." />
      <ListEditor path={['work']} def={{
        add: 'إضافة عمل', label: (i) => s(i.title), sub: (i) => s(i.tag), blank: { title: '', tag: '', text: '', media: '', poster: '', link: '' },
        fields: [
          { k: 'title', label: 'اسم العمل' }, { k: 'tag', label: 'التصنيف' },
          { k: 'text', label: 'الوصف', type: 'textarea', wide: true },
          { k: 'media', label: 'الفيديو أو الصورة', type: 'media', accept: 'video/mp4,video/webm,image/*', wide: true },
          { k: 'poster', label: 'صورة الغلاف (تظهر قبل تشغيل الفيديو)', type: 'media', accept: 'image/*', wide: true },
          { k: 'link', label: 'رابط التجربة (اختياري)', type: 'url', wide: true, hint: 'اكتب demo/ لفتح النسخة التجريبية من نظام المقهى' },
        ],
      }} />
    </Ready>
  );
}

export function Plans() {
  const { content } = useContent();
  const cur = s((content?.plans as { currency?: string } | undefined)?.currency || '$');
  return (
    <Ready>
      <PageHead title="الباقات والأسعار" sub="باقات الشركة كما تظهر في الموقع. السعر السنوي = الشهري × 10 (توفير شهرين)." />
      <Panel><Fields base={['plans']} fields={[{ k: 'currency', label: 'رمز العملة' }, { k: 'note', label: 'ملاحظة تحت الباقات', type: 'textarea', wide: true }]} /></Panel>
      <ListEditor path={['plans', 'items']} def={{
        title: 'الباقات', add: 'إضافة باقة', label: (i) => s(i.name), sub: (i) => `${s(i.monthly)}${cur} شهرياً · تجهيز ${s(i.setup)}${cur}${i.featured ? ' · الأكثر طلباً' : ''}`,
        blank: { name: '', monthly: 0, setup: 0, featured: false, features: [], modules: [] },
        fields: [
          { k: 'name', label: 'اسم الباقة' }, { k: 'featured', label: 'باقة مميّزة (الأكثر طلباً)', type: 'check' },
          { k: 'monthly', label: 'السعر الشهري', type: 'number' }, { k: 'setup', label: 'سعر التجهيز (مرة واحدة)', type: 'number' },
          { k: 'features', label: 'المميزات', type: 'lines', wide: true, hint: 'كل ميزة في سطر' },
          { k: 'link', label: 'رابط الزر (اختياري)', hint: 'إن وُضع رابط يبدأ بـ https، يفتح الزر هذه الصفحة بدل نموذج الطلب، وتظهر الأسعار «تبدأ من»' },
          { k: 'cta', label: 'نص الزر مع الرابط (اختياري)' },
          { k: 'modules', label: 'وحدات الباقة في الحاسبة', type: 'options', wide: true, options: builderOptions(content), hint: 'لزر «ابدأ من باقة» ولاقتراح الباقة الأوفر' },
        ],
      }} />
      <ListEditor path={['extras']} def={{ title: 'خدمات إضافية', add: 'إضافة خدمة', label: (i) => s(i.title), sub: (i) => s(i.price), blank: { title: '', price: '' }, fields: [{ k: 'title', label: 'الاسم' }, { k: 'price', label: 'السعر', hint: 'رقم أو «عند الطلب»' }] }} />
    </Ready>
  );
}

type Mod = { id?: string; name?: string };
const list = (v: unknown) => (Array.isArray(v) ? v : []) as Mod[];
const toOptions = (l: Mod[]) => l.filter((m) => m?.id).map((m) => [String(m.id), m.name || String(m.id)] as [string, string]);
function builderOptions(content: ReturnType<typeof useContent>['content']) { return toOptions(list((content?.builder as { modules?: unknown } | undefined)?.modules)); }

/** حقول الوحدة: مشتركة بين حاسبة الشركة وإضافات برايم كاش */
export const moduleFields = (requires: Array<[string, string]>, idHint: string, unitHint: string): Field[] => [
  { k: 'name', label: 'الاسم' }, { k: 'group', label: 'المجموعة' },
  { k: 'desc', label: 'وصف قصير', type: 'textarea', wide: true },
  { k: 'monthly', label: 'السعر الشهري', type: 'number' }, { k: 'setup', label: 'سعر التجهيز', type: 'number' },
  { k: 'requires', label: 'يحتاج أولاً', type: 'options', wide: true, options: requires, hint: 'تُختار تلقائياً مع هذا العنصر' },
  { k: 'max', label: 'أقصى عدد (0 = بضغطة واحدة)', type: 'number' }, { k: 'unit', label: 'اسم الوحدة العددية', hint: unitHint },
  { k: 'id', label: 'الرقم المرجعي (id)', type: 'id', hint: idHint },
];

export function Builder() {
  const { content } = useContent();
  return (
    <Ready>
      <PageHead title="حاسبة الباقات" sub="«صمّم باقتك» في موقع الشركة. الخادم يعيد حساب السعر من هذه القيم عند وصول الطلب." />
      <Panel><Fields base={['builder']} fields={[{ k: 'title', label: 'العنوان' }, { k: 'sub', label: 'الوصف', type: 'textarea', wide: true }]} /></Panel>
      <ListEditor path={['builder', 'modules']} def={{
        title: 'الوحدات', add: 'إضافة وحدة', label: (i) => s(i.name), sub: (i) => `${s(i.group)} · ${s(i.monthly)}$ شهرياً · تجهيز ${s(i.setup)}$`,
        blank: { id: '', group: 'وحدات', name: '', desc: '', setup: 0, monthly: 0, max: 0, unit: '', requires: [], locked: false },
        fields: [...moduleFields(builderOptions(content), 'بالإنكليزية دون مسافات، ولا يتكرر. لا تغيّره بعد النشر', 'مثل: طاولة، فرع'), { k: 'locked', label: 'أساسية (مفعّلة دائماً)', type: 'check' }],
      }} />
    </Ready>
  );
}

export function Texts() {
  return (
    <Ready>
      <PageHead title="نصوص الموقع" />
      <ListEditor path={['why']} def={iconCard('لماذا PrimeView', 'إضافة سبب')} />
      <ListEditor path={['steps']} def={{ title: 'خطوات العمل', add: 'إضافة خطوة', label: (i) => s(i.title), sub: (i) => s(i.text), blank: { title: '', text: '' }, fields: [{ k: 'title', label: 'الخطوة' }, { k: 'text', label: 'الوصف', type: 'textarea', wide: true }] }} />
      <ListEditor path={['testimonials']} def={{ title: 'آراء العملاء', add: 'إضافة رأي', label: (i) => s(i.name), sub: (i) => s(i.role), blank: { name: '', role: '', text: '' }, fields: [{ k: 'name', label: 'اسم العميل' }, { k: 'role', label: 'نوع النشاط' }, { k: 'text', label: 'رأيه', type: 'textarea', wide: true, hint: 'آراء حقيقية فقط. يختفي القسم من الموقع إذا كانت القائمة فارغة.' }] }} />
    </Ready>
  );
}

export function Contact() {
  return (
    <Ready>
      <PageHead title="التواصل" sub="تظهر في الموقع، وفي رسائل الدعم داخل برايم كاش." />
      <Panel title="البريد وحسابات التواصل">
        <Fields base={['contact']} fields={[
          { k: 'email', label: 'البريد الإلكتروني', type: 'email' }, { k: ['social', 'instagram'], label: 'رابط Instagram', type: 'url' },
          { k: ['social', 'facebook'], label: 'رابط Facebook', type: 'url' }, { k: ['social', 'tiktok'], label: 'رابط TikTok', type: 'url' },
        ]} />
      </Panel>
      <ListEditor path={['contact', 'phones']} def={{
        title: 'أرقام التواصل', add: 'إضافة رقم', label: (i) => s(i.number) || s(i.label), sub: (i) => `${s(i.label)}${i.whatsapp ? ' · واتساب' : ''}`, blank: { label: 'واتساب', number: '', whatsapp: true },
        fields: [{ k: 'label', label: 'الوصف', hint: 'مثل: المبيعات، الدعم' }, { k: 'number', label: 'الرقم مع رمز الدولة', type: 'tel', hint: 'مثل +963 9xx xxx xxx' }, { k: 'whatsapp', label: 'على هذا الرقم واتساب', type: 'check' }],
      }} />
    </Ready>
  );
}
