// إعدادات برايم كاش وإضافاته وأسعارها (المفتاح primecash في المحتوى). تظهر عند العملاء وفي صفحة الطلب فور الحفظ.
import { useContent } from '../lib/content';
import { KINDS } from '../lib/business';
import { Fields, ListEditor, Panel } from '../ui/editor';
import { PageHead } from '../ui/kit';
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
      <Panel title="أنواع النشاط المتاحة للبيع" hint="النوع غير المفعّل يختفي من صفحة الطلب فقط، ولا يتأثر العملاء الحاليون.">
        <Fields base={['primecash']} fields={Object.entries(KINDS).map(([k, l]) => ({ k: ['kinds', k], label: l, type: 'check' as const }))} />
      </Panel>
    </Ready>
  );
}

export function CashAddons() {
  const { content } = useContent();
  const addons = ((content?.primecash as { addons?: unknown } | undefined)?.addons || []) as Array<{ id: string; name: string }>;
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
