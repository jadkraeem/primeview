// =========================================================
// بيانات العمل: طلبات الزبائن (pv_orders) وعملاء برايم كاش (pv_list_cafes).
// طلب فيه نوع نشاط (kind) جاء من برايم كاش، وطلب دونه جاء من حاسبة موقع الشركة.
// =========================================================
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { errText, sb } from './supabase';
import { daysLeft } from './format';

export const KINDS: Record<string, string> = { cafe: 'مقهى', restaurant: 'مطعم', shop: 'محل تجاري', flowers: 'محل ورود وهدايا', pharmacy: 'صيدلية', library: 'مكتبة وقرطاسية', warehouse: 'مستودع', school: 'مدرسة أو معهد' };
export const STATUS: Record<string, string> = { new: 'جديد', contacted: 'تم التواصل', won: 'تم الاتفاق', lost: 'لم يكتمل' };

export interface Order {
  id: number; ref: string; created_at: string; name: string | null; phone: string | null; business: string | null; note: string | null;
  items: Array<{ id?: string; name: string; qty: number }> | null; setup: number; monthly: number; status: string; admin_note: string | null; kind: string | null; trial?: boolean;
  /** مدة الاشتراك التي اختارها العميل ومجموعها بعد الخصم (pv_0073) */
  months?: number | null; period_total?: number | null;
}
export interface Client {
  id: string; slug: string; name: string; created_at: string; kind: string | null; parent_id: string | null; owner: string | null;
  modules: Record<string, number>; ends_at: string | null; state: 'active' | 'grace' | 'expired' | 'none' | 'suspended'; order_ref: string | null; trial?: boolean; paused_days?: number | null; suspended_at?: string | null;
}
export const SOON_DAYS = 14;
export const isSoon = (c: Client) => c.state === 'active' && daysLeft(c.ends_at) <= SOON_DAYS;

interface Value {
  orders: Order[] | null; error: string;
  /** المشتركون فعلاً. التجريبيون في trials كي لا يختلطوا بالأرقام */
  clients: Client[] | null; trials: Client[] | null;
  /** من بدأ تجربته بنفسه (اسمه ورقمه). يظهر مع حسابه في «الحسابات التجريبية» لا بين طلبات الاشتراك */
  trialOrders: Order[];
  companyOrders: Order[]; cashOrders: Order[];
  /** الأخطاء المفتوحة (pv_0088) */
  openErrors: number;
  reload: () => Promise<void>;
  patchOrder: (id: number, p: Partial<Order>) => void;
  patchClient: (id: string, p: Partial<Client>) => void;
}
const Ctx = createContext<Value | null>(null);

export function BusinessProvider({ children }: { children: ReactNode }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [all, setClients] = useState<Client[] | null>(null);
  const [error, setError] = useState('');
  const [openErrors, setOpenErrors] = useState(0);
  const reload = useCallback(async () => {
    const [o, c] = await Promise.all([
      sb.from('pv_orders').select('*').order('created_at', { ascending: false }).limit(300),
      sb.rpc('pv_list_cafes'),
    ]);
    sb.rpc('pv_errors_open_count').then(({ data }) => setOpenErrors(Number(data) || 0), () => undefined);
    setError(o.error || c.error ? errText(o.error || c.error) : '');
    if (!o.error) setOrders((o.data || []) as Order[]);
    if (!c.error) setClients((c.data || []) as Client[]);
  }, []);
  useEffect(() => {
    reload();
    const vis = () => { if (!document.hidden) reload(); };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [reload]);
  const value = useMemo<Value>(() => ({
    orders, error, reload, openErrors,
    clients: all && all.filter((c) => !c.trial), trials: all && all.filter((c) => c.trial),
    companyOrders: (orders || []).filter((o) => !o.kind), cashOrders: (orders || []).filter((o) => !!o.kind && !o.trial), trialOrders: (orders || []).filter((o) => o.trial),
    patchOrder: (id, p) => setOrders((l) => l && l.map((o) => (o.id === id ? { ...o, ...p } : o))),
    patchClient: (id, p) => setClients((l) => l && l.map((c) => (c.id === id ? { ...c, ...p } : c))),
  }), [orders, all, error, reload, openErrors]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useBusinessData() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useBusinessData خارج BusinessProvider');
  return v;
}
