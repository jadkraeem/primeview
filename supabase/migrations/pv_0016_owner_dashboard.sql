-- =========================================================
-- pv_0016: لوحة المالك (نظرة عامة على اليوم) وتقرير الأصناف
-- للمالك والمدير فقط، ويحتاجان وحدة المحاسبة (مثل التقارير).
-- المبيعات = الطلبات المدفوعة وغير الملغية حسب يوم الطلب (توقيت دمشق)، كما في report.
-- دالتان للقراءة فقط: لا تغيّران أي بيانات.
-- =========================================================

-- ---------------------------------------------------------
-- نظرة عامة على اليوم
-- ---------------------------------------------------------
create or replace function public.dashboard(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_role public.cafe_role := private.acc_assert(p_cafe);
  v_day  date := (now() at time zone 'Asia/Damascus')::date;
  v_s    public.shifts := private.open_shift(p_cafe);
begin
  if v_role not in ('owner', 'manager') then raise exception 'لوحة المالك للمالك أو المدير فقط'; end if;
  return (
    with o as (select * from public.orders where cafe_id = p_cafe and day = v_day),
         paid as (select * from o where paid_at is not null and status <> 'cancelled'),
         -- أمس حتى الساعة نفسها: للمقارنة العادلة
         y as (select * from public.orders where cafe_id = p_cafe and day = v_day - 1
                 and created_at <= now() - interval '1 day' and status <> 'cancelled'),
         ex as (select * from public.expenses where cafe_id = p_cafe and day = v_day)
    select jsonb_build_object(
      'role', v_role, 'day', v_day,
      'sales',    (select coalesce(sum(total), 0) from paid),
      'paid_orders', (select count(*) from paid),
      'orders',   (select count(*) from o where status <> 'cancelled'),
      'cancelled', (select count(*) from o where status = 'cancelled' and merged_into is null),
      'by_method', jsonb_build_object(
        'cash',     (select coalesce(sum(total), 0) from paid where pay_method = 'cash'),
        'card',     (select coalesce(sum(total), 0) from paid where pay_method = 'card'),
        'transfer', (select coalesce(sum(total), 0) from paid where pay_method = 'transfer')),
      'unpaid',       (select count(*) from o where paid_at is null and status <> 'cancelled'),
      'unpaid_total', (select coalesce(sum(total), 0) from o where paid_at is null and status <> 'cancelled'),
      'live',     (select count(*) from o where status in ('new', 'preparing', 'ready')),
      'expenses', (select coalesce(sum(amount), 0) from ex),
      'yesterday', jsonb_build_object(
        'sales',  (select coalesce(sum(total), 0) from y where paid_at is not null and paid_at <= now() - interval '1 day'),
        'orders', (select count(*) from y)),
      'by_hour', (select jsonb_agg(jsonb_build_object('h', h,
          'sales', (select coalesce(sum(total), 0) from paid where extract(hour from created_at at time zone 'Asia/Damascus') = h),
          'orders', (select count(*) from o where status <> 'cancelled' and extract(hour from created_at at time zone 'Asia/Damascus') = h)) order by h)
        from generate_series(0, 23) h),
      'top_items', coalesce((select jsonb_agg(t) from (
          select l.name, sum(l.qty) qty, sum(l.qty::bigint * l.price) revenue
            from paid join public.order_lines l on l.order_id = paid.id
           group by l.name order by sum(l.qty) desc, sum(l.qty::bigint * l.price) desc limit 5) t), '[]'::jsonb),
      'latest', coalesce((select jsonb_agg(t) from (
          select id, no, kind, table_no as "table", customer_name as name, status, total,
                 paid_at is not null as paid, created_at
            from o order by created_at desc limit 8) t), '[]'::jsonb),
      'shift', case when v_s.id is not null then private.shift_totals(v_s.id) end,
      'low_stock', case when private.has_module(p_cafe, 'inventory') then coalesce((select jsonb_agg(t) from (
          select name, unit, stock, min_stock from public.inv_materials
           where cafe_id = p_cafe and active and min_stock > 0 and stock <= min_stock
           order by stock / nullif(min_stock, 0), name limit 8) t), '[]'::jsonb) else '[]'::jsonb end,
      'approvals', (select count(*) from public.approval_requests where cafe_id = p_cafe and status = 'pending'))
  );
end;
$$;

-- ---------------------------------------------------------
-- تقرير الأصناف: كل صنف في المنيو (حتى الذي لم يُبع) مع الكمية والإيراد
-- ومقارنة بالفترة السابقة بالطول نفسه. الأسطر اليدوية والأصناف المحذوفة تظهر وحدها.
-- ---------------------------------------------------------
create or replace function public.report_items(p_cafe uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_prev date;
begin
  if private.acc_assert(p_cafe) not in ('owner', 'manager') then raise exception 'التقارير للمالك أو المدير فقط'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'الفترة غير صالحة (سنة على الأكثر)'; end if;
  v_prev := p_from - (p_to - p_from + 1);
  return (
    with li as (
      select l.*, o.created_at sold_at, o.day >= p_from cur
        from public.orders o join public.order_lines l on l.order_id = o.id
       where o.cafe_id = p_cafe and o.day between v_prev and p_to
         and o.paid_at is not null and o.status <> 'cancelled'
    ),
    agg as (
      select case when not l.manual and l.item_id is not null then 'i' || l.item_id else 'n' || l.name end k,
             max(l.item_id) filter (where not l.manual) item_id, max(l.name) name, bool_or(l.manual) manual,
             coalesce(sum(l.qty) filter (where cur), 0) qty,
             coalesce(sum(l.qty::bigint * l.price) filter (where cur), 0) revenue,
             coalesce(sum(greatest(coalesce(l.menu_price, l.price) - l.price, 0)::bigint * l.qty) filter (where cur and not l.manual), 0) discount,
             count(distinct l.order_id) filter (where cur) orders,
             max(l.sold_at) filter (where cur) last_sold,
             coalesce(sum(l.qty) filter (where not cur), 0) qty_prev,
             coalesce(sum(l.qty::bigint * l.price) filter (where not cur), 0) revenue_prev
        from li l group by 1
    ),
    menu as (
      select m.id item_id, m.name, c.name category, m.price, m.available, c.sort csort, m.sort isort
        from public.menu_items m left join public.menu_categories c on c.id = m.category_id
       where m.cafe_id = p_cafe
    ),
    r as (
      select m.item_id, m.name, coalesce(m.category, 'دون قسم') category, m.price, m.available, false manual, false removed,
             coalesce(a.qty, 0) qty, coalesce(a.revenue, 0) revenue, coalesce(a.discount, 0) discount, coalesce(a.orders, 0) orders,
             a.last_sold, coalesce(a.qty_prev, 0) qty_prev, coalesce(a.revenue_prev, 0) revenue_prev, coalesce(m.csort, 99998) csort, m.isort
        from menu m left join agg a on a.item_id = m.item_id and not a.manual
      union all   -- أسطر يدوية، وأصناف حُذفت من المنيو
      select null, a.name, case when a.manual then 'أسطر يدوية' else 'أصناف محذوفة' end, null, null, a.manual, not a.manual,
             a.qty, a.revenue, a.discount, a.orders, a.last_sold, a.qty_prev, a.revenue_prev, 99999, 0
        from agg a where a.manual or a.item_id is null or not exists (select 1 from menu m where m.item_id = a.item_id)
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to, 'prev_from', v_prev, 'prev_to', p_from - 1,
      'items', coalesce((select jsonb_agg(to_jsonb(r) - 'csort' - 'isort' order by r.csort, r.isort, r.name) from r
                          where r.price is not null or r.qty > 0 or r.qty_prev > 0), '[]'::jsonb),
      'total_qty', (select coalesce(sum(qty), 0) from r),
      'total_revenue', (select coalesce(sum(revenue), 0) from r),
      'total_revenue_prev', (select coalesce(sum(revenue_prev), 0) from r))
  );
end;
$$;

revoke all on function public.dashboard(uuid), public.report_items(uuid, date, date) from public, anon;
grant execute on function public.dashboard(uuid), public.report_items(uuid, date, date) to authenticated;
