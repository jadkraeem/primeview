// =========================================================
// PrimeView — محتوى الموقع الافتراضي
// في المرحلة 2 يُقرأ هذا المحتوى من قاعدة البيانات (صفحة الإعدادات)،
// وهذا الملف يبقى احتياطاً لو تعذّر الاتصال.
// =========================================================
export const DEFAULT_CONTENT = {
  brand: {
    name: 'PrimeView',
    nameAr: 'برايم فيو',
    tagline: 'نصمّم حضورك الرقمي بمعايير عالمية',
    sub: 'استوديو تصميم مواقع وتطبيقات وأنظمة ذكية للمطاعم والمقاهي والشركات. فكرتك، بتنفيذ يليق بالعلامات العالمية.',
    words: ['مواقع', 'تطبيقات', 'أنظمة ذكية', 'هويات بصرية'],
  },

  stats: [
    { value: 100, suffix: '%', label: 'واجهة عربية احترافية' },
    { value: 24, suffix: '/7', label: 'أنظمة تعمل بلا توقف' },
    { value: 3, suffix: '', label: 'أجهزة: جوال، تابلت، كمبيوتر' },
    { value: 0, suffix: '$', label: 'أجهزة غالية تحتاجها' },
  ],

  services: [
    { icon: '🌐', title: 'تصميم مواقع', text: 'مواقع سريعة وأنيقة تعمل على كل الشاشات، وتظهر في نتائج البحث.' },
    { icon: '📱', title: 'تطبيقات جوال', text: 'تطبيقات سهلة الاستعمال لزبائنك، من الفكرة حتى النشر.' },
    { icon: '☕', title: 'أنظمة المطاعم والمقاهي', text: 'منيو رقمي بـ QR، كاشير ومحاسبة، وشاشة مطبخ بتحديث لحظي.' },
    { icon: '🎨', title: 'هوية بصرية', text: 'شعار وألوان وخطوط تعطي علامتك شخصية واضحة.' },
    { icon: '📶', title: 'NFC للطاولات', text: 'الزبون يلمس الطاولة بجواله فيفتح المنيو فوراً، بدون تصوير.' },
    { icon: '⭐', title: 'بطاقات الولاء', text: 'بطاقة أختام رقمية في محفظة الجوال ترجع الزبون إليك.' },
  ],

  work: [
    {
      title: 'Mr Black — نظام كافيه متكامل',
      tag: 'نظام مطاعم ومقاهٍ',
      text: 'منيو للزبائن عبر QR، كاشير ومحاسبة كاملة، شاشة مطبخ، ومساعد ذكاء اصطناعي للموظفين.',
      media: 'assets/work/mrblack-menu.mp4',
      poster: 'assets/work/mrblack-menu.jpg',
      link: 'demo/',
    },
    {
      title: 'لوحة الكاشير والمحاسبة',
      tag: 'Mr Black',
      text: 'نقطة بيع، ورديات وصندوق، مصاريف وأرباح، تقارير وجرد، بالوضع النهاري والليلي.',
      media: 'assets/work/mrblack-casher.mp4',
      poster: 'assets/work/mrblack-casher.jpg',
      link: 'demo/',
    },
    {
      title: 'نهاري وليلي بلمسة',
      tag: 'Mr Black',
      text: 'كل شاشات النظام تتبدّل تلقائياً بين الوضع النهاري والليلي حسب الوقت، على الجوال والكمبيوتر.',
      media: 'assets/work/mrblack-themes.mp4',
      poster: 'assets/work/mrblack-themes.jpg',
      link: '',
    },
  ],

  plans: {
    currency: '$',
    note: 'الدفع بالليرة السورية حسب سعر اليوم أو USDT. الاشتراك السنوي يوفّر عليك شهرين.',
    items: [
      {
        name: 'برايم كاش', monthly: 8, setup: 50, featured: false, modules: [],
        link: 'https://jadkraeem.github.io/primecash/signup', cta: 'اختر نظامك وابدأ الآن',
        features: ['نظام بيع ومحاسبة جاهز لنشاطك', 'ثلاث باقات: المنيو الرقمي، نظام الطلبات، النظام الكامل', 'مقاهٍ ومطاعم ومحلات ومتاجر ورود وغيرها', 'يعمل على الجوال والكمبيوتر دون تثبيت', 'تختار باقتك وتطلبها مباشرة من صفحة برايم كاش'],
      },
      {
        name: 'بريميوم', monthly: 70, setup: 550, featured: true,
        modules: ['menu', 'orders', 'kitchen', 'accounting', 'inventory', 'ai', 'loyalty', 'site', 'app'],
        features: ['كل ما في «النظام الكامل» من برايم كاش', 'موقع كامل لعلامتك بتصميم حصري', 'تطبيق أندرويد باسم محلك وشعاره لكل الموظفين', 'إشعارات فورية للطلبات والنداءات حتى والجوال مقفل', 'حركة قوية: ظهور وأعماق وشريط متحرك', 'اختبار على كل الأجهزة قبل التسليم'],
      },
      {
        name: 'إكسترا', monthly: 95, setup: 900, featured: false,
        modules: ['menu', 'orders', 'kitchen', 'accounting', 'inventory', 'ai', 'loyalty', 'site', 'app', 'stage', 'photos', 'promo'],
        features: ['كل ما في بريميوم، ومعه تطبيق أندرويد باسم محلك', 'سلايدر منتجات بحركة سينمائية بصور محلك', 'صفحة رئيسية تتحرك مع التمرير', 'تجهيز صور المنتجات بجودة عالية', 'فيديو إعلاني قصير لمحلك'],
      },
      {
        name: 'VIP', monthly: 160, setup: 2000, featured: false,
        modules: ['menu', 'orders', 'kitchen', 'accounting', 'inventory', 'ai', 'loyalty', 'site', 'app', 'stage', 'photos', 'promo', 'custom', 'domain', 'priority', 'voice'],
        features: ['كل ما في إكسترا', 'نظام وتطبيق مبرمجان خصيصاً لعملك', 'تصميم خاص مبني على فكرتك ومرجعك', 'فروع متعددة بنظام موحّد ولوحة للمالك', 'نطاق (دومين) خاص باسمك', 'دعم بأولوية وتحديثات تصميم شهرية', 'الأسعار تبدأ من 2000$ حسب الفروع والتصميم'],
      },
    ],
  },

  // «صمّم باقتك»: كل وحدة لها سعر تجهيز وسعر شهري، والمجموع يُحسب تلقائياً.
  // max = 0 وحدة تُفعَّل بضغطة، و max > 0 وحدة بعدد (طاولات، فروع). requires = وحدات لازمة لها.
  // السعر الحقيقي يُحسب مرة ثانية على السيرفر عند إرسال الطلب (pv_submit_order)، لا نثق بالمتصفح.
  builder: {
    title: 'صمّم باقتك',
    sub: 'اختر الوحدات التي تحتاجها فقط، وتُحسب الفاتورة أمامك. وإذا وُجدت باقة جاهزة أوفر، نقترحها عليك.',
    modules: [
      { id: 'menu', group: 'الأساس', name: 'المنيو الرقمي بالـ QR', desc: 'منيو بهوية مقهاك وتعديل الأصناف والأسعار بنفسك', setup: 50, monthly: 8, max: 0, unit: '', requires: [], locked: true },
      { id: 'orders', group: 'الطلبات', name: 'الطلب من الطاولة وسفري', desc: 'لوحة كاشير لحظية وطلبات من جوال الزبون', setup: 70, monthly: 12, max: 0, unit: '', requires: ['menu'] },
      { id: 'kitchen', group: 'الطلبات', name: 'شاشة المطبخ', desc: 'تنبيه صوتي وتتبّع حالة كل طلب', setup: 30, monthly: 5, max: 0, unit: '', requires: ['orders'] },
      { id: 'accounting', group: 'الإدارة', name: 'المحاسبة والورديات', desc: 'صندوق، ورديات، مصاريف وأرباح', setup: 40, monthly: 7, max: 0, unit: '', requires: ['orders'] },
      { id: 'inventory', group: 'الإدارة', name: 'المخزون والجرد', desc: 'وصفات وخصم تلقائي وتقارير', setup: 25, monthly: 4, max: 0, unit: '', requires: ['accounting'] },
      { id: 'ai', group: 'الإدارة', name: 'المساعد الذكي للموظفين', desc: 'يجاوب عن المبيعات والمخزون بالعربي', setup: 15, monthly: 2, max: 0, unit: '', requires: ['orders'] },
      { id: 'loyalty', group: 'الزبائن', name: 'بطاقة الولاء', desc: 'أختام رقمية تشجّع الزبون يرجع', setup: 25, monthly: 2, max: 0, unit: '', requires: ['menu'] },
      { id: 'nfc', group: 'الزبائن', name: 'ملصقات NFC للطاولات', desc: 'الزبون يقرّب جواله بدل مسح الـ QR', setup: 3, monthly: 0, max: 100, unit: 'طاولة', requires: ['menu'] },
      { id: 'site', group: 'الموقع والهوية', name: 'موقع كامل للعلامة + تطبيق PWA', desc: 'موقع بتصميم حصري وحركة قوية وأيقونة بشعارك', setup: 200, monthly: 20, max: 0, unit: '', requires: ['menu'] },
      { id: 'app', group: 'الموقع والهوية', name: 'تطبيق أندرويد باسم المحل', desc: 'تطبيق واحد للمالك والكاشير والعمال بإشعارات فورية', setup: 150, monthly: 10, max: 0, unit: '', requires: ['orders'] },
      { id: 'stage', group: 'الموقع والهوية', name: 'مسرح المنتج وأقسام التمرير', desc: 'سلايدر منتجات سينمائي وصفحة تتحرك مع التمرير', setup: 200, monthly: 15, max: 0, unit: '', requires: ['site'] },
      { id: 'photos', group: 'الموقع والهوية', name: 'تجهيز صور المنتجات', desc: 'قصّ الخلفية وتوحيد الإضاءة وتصدير بجودة عالية', setup: 60, monthly: 5, max: 0, unit: '', requires: ['site'] },
      { id: 'promo', group: 'الموقع والهوية', name: 'فيديو إعلاني قصير', desc: 'فيديو 20 إلى 30 ثانية لمقهاك', setup: 60, monthly: 5, max: 0, unit: '', requires: ['site'] },
      { id: 'custom', group: 'خدمات خاصة', name: 'تصميم خاص من فيديو مرجعي', desc: 'نبني حركة وهوية مبنية على مرجعك أنت', setup: 400, monthly: 20, max: 0, unit: '', requires: ['site'] },
      { id: 'domain', group: 'خدمات خاصة', name: 'نطاق (دومين) خاص', desc: 'موقعك باسمك: yourcafe.com', setup: 20, monthly: 3, max: 0, unit: '', requires: ['menu'] },
      { id: 'voice', group: 'خدمات خاصة', name: 'فيديو إعلاني بصوت بشري', desc: 'تعليق صوتي احترافي على الفيديو', setup: 100, monthly: 0, max: 0, unit: '', requires: ['promo'] },
      { id: 'priority', group: 'خدمات خاصة', name: 'دعم بأولوية وتحديثات شهرية', desc: 'تحديثات تصميم وتقرير شهري للمالك', setup: 0, monthly: 25, max: 0, unit: '', requires: ['menu'] },
      { id: 'branch', group: 'خدمات خاصة', name: 'فرع إضافي بنظام موحّد', desc: 'يُتفق على التفاصيل معنا حسب تعقيد الفروع', setup: 150, monthly: 15, max: 4, unit: 'فرع', requires: ['orders'] },
    ],
  },

  extras: [
    { title: 'ملصقات NFC للطاولات', price: 'حسب العدد' },
    { title: 'بطاقة ولاء رقمية', price: 'عند الطلب' },
    { title: 'تصميم شعار وهوية', price: 'عند الطلب' },
  ],

  why: [
    { icon: '🏆', title: 'معايير عالمية', text: 'نفس أدوات وأساليب الشركات الكبرى، بسعر يناسبك.' },
    { icon: '💬', title: 'دعم بالعربي', text: 'نفهم سوقك ولغتك، ونرد عليك بسرعة.' },
    { icon: '🔒', title: 'أمان أولاً', text: 'بياناتك محمية، والأسعار تُحسب على السيرفر لا في المتصفح.' },
    { icon: '⚡', title: 'تسليم سريع', text: 'نظامك جاهز خلال أيام، لا أشهر.' },
  ],

  steps: [
    { title: 'نسمعك', text: 'نفهم فكرتك وزبائنك وما تحتاجه فعلاً.' },
    { title: 'نصمّم', text: 'تشوف شكل مشروعك قبل أي سطر برمجة.' },
    { title: 'نبني', text: 'ننفّذ ونختبر على كل الأجهزة.' },
    { title: 'نسلّم وندعمك', text: 'نطلق مشروعك ونبقى معك بعد التسليم.' },
  ],

  // آراء حقيقية فقط، تُضاف من صفحة الإعدادات. القسم يختفي إذا كانت القائمة فارغة.
  testimonials: [],

  contact: {
    phones: [
      { label: 'واتساب', number: '+352 681 555 332', whatsapp: true },
    ],
    email: '',
    social: { instagram: 'https://www.instagram.com/primeview_sy/', facebook: 'https://www.facebook.com/share/1CGFDzJj2e/', tiktok: '' },
  },

  // برايم كاش (برنامج البيع والمحاسبة): يقرأ هذه الإعدادات عند فتحه
  primecash: {
    tagline: 'نظام البيع والمحاسبة لأعمالك',
    notice: '',
    // أنواع النشاط المعروضة للبيع الآن
    kinds: { cafe: true, restaurant: true, shop: true, flowers: true, warehouse: true, school: true, pharmacy: true, library: true },
    // دليل الإضافات وأسعارها: النسخة المعتمدة في القاعدة (pv_0030)، وتُعدَّل من صفحة الإعدادات
    addons: [],
    // الباقات الجاهزة (pv_0037)، تُعدَّل من لوحة الإدارة ← برايم كاش ← الباقات
    plans: [],
    plans_note: '',
    // التجربة المجانية التي يبدؤها الزائر بنفسه (pv_0042)
    trial: { on: false, days: 7 },
  },
};

/** الباقات المحفوظة بالقاعدة قبل الحاسبة ما فيها «modules»: بنكمّلها من الافتراضي بالاسم (بدون ما نغيّر أسعارها). */
export function withPlanModules(c) {
  const byName = Object.fromEntries(DEFAULT_CONTENT.plans.items.map((p) => [p.name, p.modules]));
  (c.plans?.items || []).forEach((it) => { if (!Array.isArray(it.modules) && byName[it.name]) it.modules = [...byName[it.name]]; });
  return c;
}
