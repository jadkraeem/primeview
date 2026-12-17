// =========================================================
// خريطة اللوحة: قسمان لا يختلطان — الشركة (PrimeView)، وبرايم كاش (المنتج).
// =========================================================
import {
  AppWindow, BadgeDollarSign, Bug, Boxes, BriefcaseBusiness, Calculator, CirclePlus, Clock, FileText, Headset, Inbox, LayoutDashboard, Phone, Settings, Sparkles, Store, UsersRound, type LucideIcon,
} from 'lucide-react';

export type Area = 'company' | 'primecash';
export interface NavItem { to: string; label: string; icon: LucideIcon; badge?: 'companyOrders' | 'cashOrders' | 'trialOrders' | 'errors'; keys?: string[] }

export const AREAS: Record<Area, { label: string; home: string; nav: NavItem[] }> = {
  company: {
    label: 'الشركة', home: '/',
    nav: [
      { to: '/', label: 'نظرة عامة', icon: LayoutDashboard },
      { to: '/company/orders', label: 'طلبات التصميم', icon: Inbox, badge: 'companyOrders' },
      { to: '/company/home', label: 'الواجهة الأولى', icon: AppWindow, keys: ['brand', 'stats'] },
      { to: '/company/services', label: 'الخدمات', icon: Sparkles, keys: ['services'] },
      { to: '/company/work', label: 'الأعمال', icon: BriefcaseBusiness, keys: ['work'] },
      { to: '/company/plans', label: 'الباقات والأسعار', icon: BadgeDollarSign, keys: ['plans', 'extras'] },
      { to: '/company/builder', label: 'حاسبة الباقات', icon: Calculator, keys: ['builder'] },
      { to: '/company/texts', label: 'نصوص الموقع', icon: FileText, keys: ['why', 'steps', 'testimonials'] },
      { to: '/company/contact', label: 'التواصل', icon: Phone, keys: ['contact'] },
      { to: '/company/projects', label: 'برايم تيم — فريق العمل', icon: UsersRound },
    ],
  },
  primecash: {
    label: 'برايم كاش', home: '/primecash',
    nav: [
      { to: '/primecash', label: 'نظرة عامة', icon: LayoutDashboard },
      { to: '/primecash/clients', label: 'العملاء والاشتراكات', icon: Store },
      { to: '/primecash/trials', label: 'الحسابات التجريبية', icon: Clock, badge: 'trialOrders' },
      { to: '/primecash/orders', label: 'طلبات الاشتراك', icon: Inbox, badge: 'cashOrders' },
      { to: '/primecash/support', label: 'خدمة العملاء', icon: Headset },
      { to: '/primecash/errors', label: 'تنبيهات الأخطاء', icon: Bug, badge: 'errors' },
      { to: '/primecash/plans', label: 'الباقات', icon: BadgeDollarSign, keys: ['primecash'] },
      { to: '/primecash/addons', label: 'الإضافات والأسعار', icon: Boxes, keys: ['primecash'] },
      { to: '/primecash/settings', label: 'إعدادات البرنامج', icon: Settings, keys: ['primecash'] },
    ],
  },
};
export const areaOf = (path: string): Area => (path.startsWith('/primecash') ? 'primecash' : 'company');
export const ADD_ICON = CirclePlus;
