// إعدادات برايم كاش وإضافاته وأسعارها (المفتاح primecash في المحتوى). تظهر عند العملاء وفي صفحة الطلب فور الحفظ.
import { useContent } from '../lib/content';
import { KINDS } from '../lib/business';
import { Fields, ListEditor, Panel } from '../ui/editor';
import { PageHead } from '../ui/kit';
import { periodLabel } from '../lib/format';
import { moduleFields, Ready } from './Company';

export function CashSettings() {
  return (
    <Ready>
      <PageHead title="إعدادات البرنامج" sub="تظهر داخل برايم كاش فور الحفظ." />
      <Panel title="رسالة لكل المستخدمين" hint="تظهر أعلى البرنامج عند كل العملاء، مثل: «صيانة الليلة من 2 إلى 3». اتركها فارغة لإخفائها.">
        <Fields base={['primecash']} fields={[{ k: 'notice', label: 'نص الرسالة', type: 'textarea', wide: true }]} />
      </Panel>
      <Panel title="شاشة الدخول وصفحة الطلب">
        <Fields base={['primecash']} fields={[{ k: 'tagline', label: 'الوصف تحت الشعار', wide: true }]} />
      </Panel>
      <Panel title="التجربة المجانية" hint="زر «جرّب مجاناً» في صفحة الدخول وصفحة الطلب: ينشئ الزائر حسابه ويدخل فوراً، ويصلك رقمه في «الحسابات التجريبية». تجربة واحدة لكل رقم جوال.">
        <Fields base={['primecash']} fields={[{ k: ['trial', 'on'], label: 'متاحة للزوار', type: 'check' }, { k: ['trial', 'days'], label: 'عدد الأيام (من 1 إلى 30)', type: 'number' }]} />
      </Panel>
      <Panel title="أنواع النشاط المتاحة للبيع" hint="النوع غير المفعّل يختفي من صفحة الطلب فقط، ولا يتأثر العملاء الحاليون.">
        <Fields base={['primecash']} fields={Object.entries(KINDS).map(([k, l]) => ({ k: ['kinds', k], label: l, type: 'check' as const }))} />
      </Panel>
    </Ready>
  );
}

interface Addon { id: string; name: string; monthly: number; setup: number }
const useAddons = () => ((useContent().content?.primecash as { addons?: unknown } | undefined)?.addons || []) as Addon[];

export function CashPlans() {
  const addons = useAddons().filter((a) => a?.id);
  // مقارنة سعر الباقة بسعر أدواتها منفردة، كي لا تصير الباقة أغلى دون انتباه
  const alone = (ids: unknown) => (Array.isArray(ids) ? ids : []).reduce<{ m: number; s: number }>((t, id) => { const a = addons.find((x) => x.id === id); return { m: t.m + (a?.monthly || 0), s: t.s + (a?.setup || 0) }; }, { m: 0, s: 0 });
  return (
    <Ready>
      <PageHead title="الباقات" sub="باقات جاهزة في صفحة طلب برايم كاش، ويمكن للعميل أن يضيف فوقها. مستقلة عن باقات الشركة." />
      <Panel><Fields base={['primecash']} fields={[{ k: 'plans_note', label: 'ملاحظة تحت الباقات', type: 'textarea', wide: true }]} /></Panel>
      <ListEditor path={['primecash', 'periods']} def={{
        title: 'مدد الاشتراك', add: 'إضافة مدة',
        label: (i) => periodLabel(Number(i.months) || 1),
        sub: (i) => `${Number(i.off) > 0 ? `خصم ${i.off}%` : 'دون خصم'}${i.enabled === false ? ' · مخفية' : ''}`,
        blank: { months: 1, off: 0, enabled: true },
        fields: [
          { k: 'months', label: 'عدد الأشهر (1 إلى 36)', type: 'number' },
          { k: 'off', label: 'نسبة الخصم % على المدة كاملة', type: 'number', hint: 'مثلاً 15 للسنة. 0 = دون خصم' },
          { k: 'enabled', label: 'تظهر للعميل', type: 'check' },
        ],
      }} />
      <p className="muted small">إن كانت القائمة فارغة تظهر المدد الافتراضية: شهر، 3 أشهر، 6 أشهر بخصم 5%، سنة بخصم 15%. يختار العميل المدة في صفحة الطلب، ويُعاد حساب المجموع في الخادم، ويقترحها التفعيل تلقائياً.</p>
      <ListEditor path={['primecash', 'plans']} def={{
        add: 'إضافة باقة', label: (i) => String(i.name ?? ''),
        sub: (i) => { const a = alone(i.modules); return `${i.monthly ?? 0}$ شهرياً · تجهيز ${i.setup ?? 0}$ (أدواتها منفردة: ${a.m}$ · ${a.s}$)${i.featured ? ' · الأكثر طلباً' : ''}`; },
        blank: { id: '', name: '', monthly: 0, setup: 0, featured: false, kinds: [], modules: [], features: [] },
        fields: [
          { k: 'name', label: 'اسم الباقة' }, { k: 'featured', label: 'باقة مميّزة (الأكثر طلباً)', type: 'check' },
          { k: 'monthly', label: 'السعر الشهري', type: 'number' }, { k: 'setup', label: 'سعر التجهيز (مرة واحدة)', type: 'number' },
          { k: 'kinds', label: 'لأي أنواع النشاط', type: 'options', wide: true, options: Object.entries(KINDS) },
          { k: 'modules', label: 'الأدوات التي تفتحها', type: 'options', wide: true, options: addons.map((a) => [a.id, a.name]) },
          { k: 'features', label: 'المميزات المعروضة', type: 'lines', wide: true, hint: 'كل ميزة في سطر' },
          { k: 'id', label: 'الرقم المرجعي (id)', type: 'id', hint: 'بالإنكليزية دون مسافات، ولا يتكرر' },
        ],
      }} />
    </Ready>
  );
}

export function CashAddons() {
  const addons = useAddons();
  return (
    <Ready>
      <PageHead title="الإضافات والأسعار" sub="ما يختاره العميل في صفحة طلب برايم كاش حسب نوع نشاطه. مستقلة عن أسعار خدمات الشركة." />
      <ListEditor path={['primecash', 'addons']} def={{
        add: 'إضافة جديدة', label: (i) => String(i.name ?? ''), sub: (i) => `${i.monthly ?? 0}$ شهرياً · تجهيز ${i.setup ?? 0}$ · ${(Array.isArray(i.kinds) ? i.kinds : []).map((k) => KINDS[String(k)] || k).join('، ')}`,
        blank: { id: '', group: 'الإضافات', name: '', desc: '', setup: 0, monthly: 0, max: 0, unit: '', kinds: [], requires: [], locked: false },
        fields: [
          { k: 'kinds', label: 'لأي أنواع النشاط', type: 'options', wide: true, options: Object.entries(KINDS) },
          ...moduleFields(addons.filter((a) => a?.id).map((a) => [a.id, a.name]), 'لا تغيّره: البرنامج يفتح الأداة به. المبرمجة: menu, orders, accounting, kitchen, loyalty, credit, preorders, suppliers, inventory, school, ai, branch', 'مثل: فرع'),
          { k: 'locked', label: 'أساسية (مطلوبة دائماً لهذا النوع)', type: 'check' },
        ],
      }} />
    </Ready>
  );
}
