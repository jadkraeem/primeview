-- =========================================================
-- PrimeView — 0008: المخزون والجرد (المرحلة ٤ب، الوحدة 'inventory')
-- المواد (غرام/مل/قطعة) برصيدها وحد التنبيه ومتوسط كلفتها، ووصفة لكل صنف بالمنيو.
-- كل صنف بينباع بينخصم من المواد لحاله (trigger على أسطر الطلب)، وإذا انلغى الطلب بترجع المواد.
-- الشراء بيحدّث متوسط الكلفة (وممكن ينسجّل مصروف)، الهدر، والجرد بيصحّح الرصيد ويسجّل الفرق.
-- كل تغيير بالرصيد إلو «حركة» بسجل الحركات، فما في رقم بيتغيّر بلا أثر.
-- غير مدمّر: جداول ودوال و triggers جديدة بس.
-- =========================================================

create table if not exists public.inv_materials (
  id          bigint generated always as identity primary key,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 60),
  unit        text not null check (unit in ('g', 'ml', 'pc')),
  stock       numeric(14, 3) not null default 0,
  min_stock   numeric(14, 3) not null default 0 check (min_stock >= 0),
  cost        numeric(16, 4) not null default 0 check (cost >= 0),   -- متوسط كلفة الوحدة (ل.س للغرام/المل/القطعة)
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, cafe_id)
);
create unique index if not exists inv_materials_name_idx on public.inv_materials (cafe_id, lower(name)) where active;

create table if not exists public.inv_recipes (
  cafe_id      uuid not null references public.cafes (id) on delete cascade,
  item_id      bigint not null references public.menu_items (id) on delete cascade,
  material_id  bigint not null,
  qty          numeric(12, 3) not null check (qty > 0 and qty <= 100000),
  primary key (item_id, material_id),
  foreign key (material_id, cafe_id) references public.inv_materials (id, cafe_id) on delete cascade
);
create index if not exists inv_recipes_material_idx on public.inv_recipes (material_id);

create table if not exists public.inv_moves (
  id               bigint generated always as identity primary key,
  cafe_id          uuid not null references public.cafes (id) on delete cascade,
  material_id      bigint not null,
  kind             text not null check (kind in ('purchase', 'sale', 'cancel', 'waste', 'count')),
  qty              numeric(14, 3) not null,            -- التغيير على الرصيد (+ أو −)
  value            numeric(18, 2) not null default 0,  -- القيمة بالليرة (موجبة)
  stock_after      numeric(14, 3) not null,
  order_id         bigint references public.orders (id) on delete set null,
  note             text not null default '' check (char_length(note) <= 200),
  created_by       uuid references auth.users (id) on delete set null,
  created_by_name  text not null default '',
  day              date not null default (now() at time zone 'Asia/Damascus')::date,
  created_at       timestamptz not null default now(),
  foreign key (material_id, cafe_id) references public.inv_materials (id, cafe_id) on delete cascade
);
create index if not exists inv_moves_cafe_idx on public.inv_moves (cafe_id, created_at desc);
create index if not exists inv_moves_order_idx on public.inv_moves (order_id) where order_id is not null;
create index if not exists inv_moves_material_idx on public.inv_moves (material_id, created_at desc);

alter table public.inv_materials enable row level security;
alter table public.inv_recipes   enable row level security;
alter table public.inv_moves     enable row level security;
revoke all on public.inv_materials, public.inv_recipes, public.inv_moves from anon, authenticated;

-- ---------------------------------------------------------
-- مساعدات
-- ---------------------------------------------------------
-- وحدة المخزون مفعّلة للمقهى (بدون شرط عضوية: للبيع التلقائي من طلب الزبون)
create or replace function private.inv_on(p_cafe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (s.modules ? 'inventory') and private.sub_state(s.ends_at) in ('active', 'grace')
                   from public.subscriptions s where s.cafe_id = p_cafe), false);
$$;

-- عضو والوحدة مفعّلة. p_boss = للمالك والمدير بس. بترجع الدور
create or replace function private.inv_assert(p_cafe uuid, p_boss boolean) returns public.cafe_role
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
begin
  if v_role is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  if not private.has_module(p_cafe, 'inventory') then
    raise exception 'المخزون مو مفعّل أو الاشتراك منتهي (بياناتك محفوظة)';
  end if;
  if p_boss and v_role not in ('owner', 'manager') then raise exception 'هالعملية للمالك أو المدير'; end if;
  return v_role;
end;
$$;

-- تحريك الرصيد مع تسجيل الحركة (المكان الوحيد اللي بيغيّر stock)
create or replace function private.inv_move(p_cafe uuid, p_material bigint, p_kind text, p_qty numeric, p_value numeric,
  p_order bigint, p_note text) returns numeric
language plpgsql security definer set search_path = '' as $$
declare v_after numeric;
begin
  update public.inv_materials set stock = stock + p_qty, updated_at = now()
   where id = p_material and cafe_id = p_cafe returning stock into v_after;
  if v_after is null then raise exception 'المادة مو موجودة'; end if;
  insert into public.inv_moves (cafe_id, material_id, kind, qty, value, stock_after, order_id, note, created_by, created_by_name)
  values (p_cafe, p_material, p_kind, p_qty, round(abs(coalesce(p_value, 0)), 2), v_after, p_order, left(coalesce(p_note, ''), 200),
          auth.uid(), coalesce(private.my_name(p_cafe), ''));
  return v_after;
end;
$$;

-- البيع: كل سطر طلب بيخصم مواد وصفة صنفه
create or replace function private.inv_on_line() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_cafe uuid; r record;
begin
  if new.item_id is null then return new; end if;
  select cafe_id into v_cafe from public.orders where id = new.order_id;
  if v_cafe is null or not private.inv_on(v_cafe) then return new; end if;
  for r in select rc.material_id, rc.qty * new.qty as q, m.cost from public.inv_recipes rc
             join public.inv_materials m on m.id = rc.material_id where rc.item_id = new.item_id loop
    perform private.inv_move(v_cafe, r.material_id, 'sale', -r.q, r.q * r.cost, new.order_id, '');
  end loop;
  return new;
end;
$$;

-- الإلغاء: بترجع نفس الكميات اللي انخصمت لهالطلب
create or replace function private.inv_on_cancel() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  for r in select material_id, -sum(qty) as q, sum(case when kind = 'sale' then value else -value end) as v from public.inv_moves
            where order_id = new.id and kind in ('sale', 'cancel') group by material_id having sum(qty) <> 0 loop
    perform private.inv_move(new.cafe_id, r.material_id, 'cancel', r.q, r.v, new.id, 'إلغاء الطلب #' || new.no);
  end loop;
  return new;
end;
$$;

drop trigger if exists inv_order_line_sale on public.order_lines;
create trigger inv_order_line_sale after insert on public.order_lines
  for each row execute function private.inv_on_line();
drop trigger if exists inv_order_cancel on public.orders;
create trigger inv_order_cancel after update of status on public.orders
  for each row when (new.status = 'cancelled' and old.status is distinct from 'cancelled')
  execute function private.inv_on_cancel();

revoke all on function private.inv_on(uuid), private.inv_assert(uuid, boolean),
  private.inv_move(uuid, bigint, text, numeric, numeric, bigint, text), private.inv_on_line(), private.inv_on_cancel() from public;

-- ---------------------------------------------------------
-- للموظفين
-- ---------------------------------------------------------
-- كل شي بشاشة المخزون: المواد، الأصناف مع وصفاتها وكلفتها، وآخر الحركات
create or replace function public.inv_admin(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.inv_assert(p_cafe, false);
        v_boss boolean := v_role in ('owner', 'manager');
begin
  return jsonb_build_object('role', v_role,
    'materials', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'unit', m.unit,
        'stock', m.stock, 'min', m.min_stock, 'cost', case when v_boss then m.cost end,
        'used_in', (select count(*) from public.inv_recipes r where r.material_id = m.id)) order by lower(m.name))
      from public.inv_materials m where m.cafe_id = p_cafe and m.active), '[]'::jsonb),
    'items', case when v_boss then coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'price', i.price,
        'category', c.name,
        'recipe', coalesce((select jsonb_agg(jsonb_build_object('material_id', r.material_id, 'qty', r.qty) order by r.material_id)
                            from public.inv_recipes r where r.item_id = i.id), '[]'::jsonb),
        'cost', (select coalesce(round(sum(r.qty * m.cost)), 0) from public.inv_recipes r
                   join public.inv_materials m on m.id = r.material_id where r.item_id = i.id))
        order by c.sort, c.id, i.sort, i.id)
      from public.menu_items i join public.menu_categories c on c.id = i.category_id where i.cafe_id = p_cafe), '[]'::jsonb)
      else '[]'::jsonb end,
    'moves', coalesce((select jsonb_agg(x order by x.at desc) from (
        select mv.id, mv.material_id, m.name, m.unit, mv.kind, mv.qty, case when v_boss then mv.value end as value,
               mv.stock_after, mv.note, mv.created_by_name as by, mv.created_at as at,
               (select o.no from public.orders o where o.id = mv.order_id) as order_no
          from public.inv_moves mv join public.inv_materials m on m.id = mv.material_id
         where mv.cafe_id = p_cafe order by mv.created_at desc, mv.id desc limit 80) x), '[]'::jsonb));
end;
$$;

-- مادة جديدة أو تعديل (الاسم، الوحدة، حد التنبيه). الوحدة ما بتتغيّر إذا في حركات
create or replace function public.inv_save_material(p_cafe uuid, p_id bigint, p_name text, p_unit text, p_min numeric)
returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'); v_id bigint; v_old public.inv_materials;
begin
  perform private.inv_assert(p_cafe, true);
  if char_length(v_name) not between 1 and 60 then raise exception 'اكتب اسم المادة'; end if;
  if coalesce(p_unit, '') not in ('g', 'ml', 'pc') then raise exception 'اختار الوحدة'; end if;
  if p_min is null or p_min < 0 or p_min > 100000000 then raise exception 'حد التنبيه غير صالح'; end if;
  if exists (select 1 from public.inv_materials where cafe_id = p_cafe and active and lower(name) = lower(v_name)
               and id is distinct from p_id) then
    raise exception 'في مادة بنفس الاسم';
  end if;
  if (select count(*) from public.inv_materials where cafe_id = p_cafe and active) >= 300 and p_id is null then
    raise exception 'وصلت للحد الأعلى للمواد (300)';
  end if;
  if p_id is null then
    insert into public.inv_materials (cafe_id, name, unit, min_stock) values (p_cafe, v_name, p_unit, p_min) returning id into v_id;
  else
    select * into v_old from public.inv_materials where id = p_id and cafe_id = p_cafe and active;
    if v_old.id is null then raise exception 'المادة مو موجودة'; end if;
    if v_old.unit <> p_unit and exists (select 1 from public.inv_moves where material_id = p_id) then
      raise exception 'ما بيصير تغيّر وحدة مادة إلها حركات. اعمل مادة جديدة';
    end if;
    update public.inv_materials set name = v_name, unit = p_unit, min_stock = p_min, updated_at = now() where id = p_id;
    v_id := p_id;
  end if;
  return v_id;
end;
$$;

-- حذف مادة: بتنأرشف (حركاتها القديمة بتضل)، وبتنشال من كل الوصفات
create or replace function public.inv_delete_material(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.inv_assert(p_cafe, true);
  update public.inv_materials set active = false, updated_at = now() where id = p_id and cafe_id = p_cafe and active;
  if not found then raise exception 'المادة مو موجودة'; end if;
  delete from public.inv_recipes where material_id = p_id;
end;
$$;

-- وصفة الصنف (بتستبدل القديمة): [{material_id, qty}]
create or replace function public.inv_set_recipe(p_cafe uuid, p_item bigint, p_lines jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform private.inv_assert(p_cafe, true);
  if not exists (select 1 from public.menu_items where id = p_item and cafe_id = p_cafe) then raise exception 'الصنف مو موجود'; end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 30 then raise exception 'الوصفة غير صالحة'; end if;
  for r in select e from jsonb_array_elements(p_lines) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'material_id', '') !~ '^[0-9]{1,15}$'
       or coalesce(r.e->>'qty', '') !~ '^[0-9]{1,6}(\.[0-9]{1,3})?$' or (r.e->>'qty')::numeric <= 0 then
      raise exception 'كمية غير صالحة بالوصفة';
    end if;
    if not exists (select 1 from public.inv_materials where id = (r.e->>'material_id')::bigint and cafe_id = p_cafe and active) then
      raise exception 'في مادة بالوصفة مو موجودة';
    end if;
  end loop;
  if (select count(distinct e->>'material_id') from jsonb_array_elements(p_lines) e) <> jsonb_array_length(p_lines) then
    raise exception 'المادة مكررة بالوصفة';
  end if;
  delete from public.inv_recipes where item_id = p_item;
  insert into public.inv_recipes (cafe_id, item_id, material_id, qty)
  select p_cafe, p_item, (e->>'material_id')::bigint, (e->>'qty')::numeric from jsonb_array_elements(p_lines) e;
end;
$$;

-- شراء: بيزيد الرصيد وبيحدّث متوسط الكلفة. ممكن ينسجّل مصروف «مواد أولية» كمان
create or replace function public.inv_purchase(p_cafe uuid, p_material bigint, p_qty numeric, p_total bigint,
  p_as_expense boolean, p_from_drawer boolean, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.inv_assert(p_cafe, false); v_m public.inv_materials; v_after numeric;
begin
  if v_role = 'kitchen' then raise exception 'تسجيل المشتريات للكاشير والإدارة'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 100000000 then raise exception 'اكتب الكمية'; end if;
  if p_total is null or p_total < 0 or p_total > 1000000000000 then raise exception 'السعر غير صالح'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  select * into v_m from public.inv_materials where id = p_material and cafe_id = p_cafe and active for update;
  if v_m.id is null then raise exception 'المادة مو موجودة'; end if;
  if coalesce(p_as_expense, false) and p_total > 0 then
    perform public.expense_add(p_cafe, p_total, 'مواد أولية',
      left(v_m.name || case when btrim(coalesce(p_note, '')) <> '' then ' · ' || btrim(p_note) else '' end, 200), coalesce(p_from_drawer, false));
  end if;
  -- متوسط الكلفة: (الموجود × كلفته + المشترى بسعره) ÷ المجموع. الرصيد السالب منعتبره صفر
  update public.inv_materials set cost = case when greatest(v_m.stock, 0) + p_qty > 0
      then (greatest(v_m.stock, 0) * v_m.cost + p_total) / (greatest(v_m.stock, 0) + p_qty) else v_m.cost end
   where id = v_m.id;
  v_after := private.inv_move(p_cafe, v_m.id, 'purchase', p_qty, p_total, null, btrim(coalesce(p_note, '')));
  perform private.orders_ping(p_cafe, null, null);
  return jsonb_build_object('stock', v_after);
end;
$$;

-- هدر أو تالف (كل الموظفين، والمطبخ كمان)
create or replace function public.inv_waste(p_cafe uuid, p_material bigint, p_qty numeric, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_m public.inv_materials; v_after numeric;
begin
  perform private.inv_assert(p_cafe, false);
  if p_qty is null or p_qty <= 0 or p_qty > 100000000 then raise exception 'اكتب الكمية'; end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 1 and 200 then raise exception 'اكتب السبب (مثلاً: انكب، خرب)'; end if;
  select * into v_m from public.inv_materials where id = p_material and cafe_id = p_cafe and active for update;
  if v_m.id is null then raise exception 'المادة مو موجودة'; end if;
  v_after := private.inv_move(p_cafe, v_m.id, 'waste', -p_qty, p_qty * v_m.cost, null, btrim(p_note));
  perform private.orders_ping(p_cafe, null, null);
  return jsonb_build_object('stock', v_after);
end;
$$;

-- الجرد: [{material_id, counted}] — بيصحّح الرصيد للمعدود وبيسجّل الفرق
create or replace function public.inv_count(p_cafe uuid, p_lines jsonb, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r record; v_m public.inv_materials; v_n integer := 0; v_value numeric := 0; v_d numeric;
begin
  perform private.inv_assert(p_cafe, true);
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 or jsonb_array_length(p_lines) > 300 then
    raise exception 'اكتب الكميات المعدودة';
  end if;
  for r in select e from jsonb_array_elements(p_lines) e loop
    if coalesce(r.e->>'material_id', '') !~ '^[0-9]{1,15}$' or coalesce(r.e->>'counted', '') !~ '^[0-9]{1,9}(\.[0-9]{1,3})?$' then
      raise exception 'كمية غير صالحة بالجرد';
    end if;
    select * into v_m from public.inv_materials where id = (r.e->>'material_id')::bigint and cafe_id = p_cafe and active for update;
    if v_m.id is null then raise exception 'في مادة بالجرد مو موجودة'; end if;
    v_d := (r.e->>'counted')::numeric - v_m.stock;
    if v_d <> 0 then
      perform private.inv_move(p_cafe, v_m.id, 'count', v_d, abs(v_d) * v_m.cost, null, left('جرد' || coalesce(' · ' || nullif(btrim(p_note), ''), ''), 200));
      v_n := v_n + 1; v_value := v_value + v_d * v_m.cost;
    end if;
  end loop;
  perform private.orders_ping(p_cafe, null, null);
  return jsonb_build_object('changed', v_n, 'value', round(v_value));
end;
$$;

-- تقرير المخزون لفترة (المالك والمدير): الاستهلاك، الهدر، المشتريات، فروقات الجرد، وكلفة المبيعات والربح الإجمالي
create or replace function public.inv_report(p_cafe uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.inv_assert(p_cafe, true);
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then raise exception 'الفترة غير صالحة (لحد سنة)'; end if;
  return (
    with mv as (select * from public.inv_moves where cafe_id = p_cafe and day between p_from and p_to),
    sales as (select coalesce(sum(total), 0) s from public.orders where cafe_id = p_cafe and day between p_from and p_to
                and paid_at is not null and status <> 'cancelled')
    select jsonb_build_object(
      'sales', (select s from sales),
      'cogs', round((select coalesce(sum(case when kind = 'sale' then value when kind = 'cancel' then -value else 0 end), 0) from mv)),
      'waste', round((select coalesce(sum(value), 0) from mv where kind = 'waste')),
      'purchases', round((select coalesce(sum(value), 0) from mv where kind = 'purchase')),
      'count_diff', round((select coalesce(sum(sign(qty) * value), 0) from mv where kind = 'count')),
      'usage', coalesce((select jsonb_agg(u order by u.value desc) from (
          select m.name, m.unit, -sum(mv.qty) as qty, round(sum(case when mv.kind = 'sale' then mv.value else -mv.value end)) as value
            from mv join public.inv_materials m on m.id = mv.material_id
           where mv.kind in ('sale', 'cancel') group by m.id, m.name, m.unit having sum(mv.qty) <> 0
           order by 4 desc limit 15) u), '[]'::jsonb),
      'waste_list', coalesce((select jsonb_agg(w order by w.value desc) from (
          select m.name, m.unit, -sum(mv.qty) as qty, round(sum(mv.value)) as value
            from mv join public.inv_materials m on m.id = mv.material_id where mv.kind = 'waste'
           group by m.id, m.name, m.unit order by 4 desc limit 10) w), '[]'::jsonb)));
end;
$$;

-- ---------------------------------------------------------
-- الصلاحيات
-- ---------------------------------------------------------
revoke all on function public.inv_admin(uuid), public.inv_save_material(uuid, bigint, text, text, numeric),
  public.inv_delete_material(uuid, bigint), public.inv_set_recipe(uuid, bigint, jsonb),
  public.inv_purchase(uuid, bigint, numeric, bigint, boolean, boolean, text), public.inv_waste(uuid, bigint, numeric, text),
  public.inv_count(uuid, jsonb, text), public.inv_report(uuid, date, date) from public, anon, authenticated;
grant execute on function public.inv_admin(uuid), public.inv_save_material(uuid, bigint, text, text, numeric),
  public.inv_delete_material(uuid, bigint), public.inv_set_recipe(uuid, bigint, jsonb),
  public.inv_purchase(uuid, bigint, numeric, bigint, boolean, boolean, text), public.inv_waste(uuid, bigint, numeric, text),
  public.inv_count(uuid, jsonb, text), public.inv_report(uuid, date, date) to authenticated;
