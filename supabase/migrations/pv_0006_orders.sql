-- =========================================================
-- PrimeView — 0006: الطلبات والمطبخ (المرحلة ٣)
-- الزبون بيطلب من منيو الطاولة (أو سفري)، الكاشير بيشوف الطلبات لحظياً وبيدخّل طلبات الكاونتر،
-- والمطبخ بيحضّر. الوحدات: 'orders' (الطلبات والكاشير) و 'kitchen' (شاشة المطبخ).
-- الأسعار بتنحسب هون من جدول الأصناف، وما منثق بأي رقم من المتصفح.
-- التحديث الحي: إشارة بدون بيانات على 'orders:<cafe_id>' للموظفين،
-- وحالة الطلب بس على 'order:<token>' للزبون (الرمز عشوائي وما بينعرف).
-- غير مدمّر: جداول ودوال جديدة، و public_menu تُستبدل بنفس التوقيع (بتضيف معلومات الطلب).
-- =========================================================

do $$ begin
  create type public.order_status as enum ('new', 'preparing', 'ready', 'done', 'cancelled');
exception when duplicate_object then null; end $$;

create table if not exists public.order_settings (
  cafe_id     uuid primary key references public.cafes (id) on delete cascade,
  tables      integer not null default 10 check (tables between 0 and 200),
  accepting   boolean not null default true,     -- استقبال طلبات الزبائن من المنيو
  takeaway    boolean not null default true,     -- السفري من المنيو
  updated_at  timestamptz not null default now()
);

create table if not exists public.orders (
  id              bigint generated always as identity primary key,
  cafe_id         uuid not null references public.cafes (id) on delete cascade,
  day             date not null,                 -- يوم المقهى (توقيت دمشق) لترقيم الطلبات من ١ كل يوم
  no              integer not null check (no > 0),
  kind            text not null check (kind in ('table', 'takeaway', 'counter')),
  table_no        integer check (table_no between 1 and 200),
  customer_name   text not null default '' check (char_length(customer_name) <= 40),
  customer_phone  text not null default '' check (customer_phone ~ '^(|09[0-9]{8})$'),
  note            text not null default '' check (char_length(note) <= 200),
  source          text not null check (source in ('customer', 'staff')),
  status          public.order_status not null default 'new',
  total           bigint not null check (total >= 0),
  token           uuid not null default gen_random_uuid() unique,
  cancel_reason   text not null default '' check (char_length(cancel_reason) <= 120),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  ready_at        timestamptz,
  unique (cafe_id, day, no),
  check ((kind = 'table') = (table_no is not null))
);
create index if not exists orders_cafe_status_idx on public.orders (cafe_id, status, created_at);
create index if not exists orders_cafe_day_idx on public.orders (cafe_id, day, no desc);

create table if not exists public.order_lines (
  id        bigint generated always as identity primary key,
  order_id  bigint not null references public.orders (id) on delete cascade,
  item_id   bigint references public.menu_items (id) on delete set null,
  name      text not null check (char_length(name) between 1 and 80),
  price     integer not null check (price >= 0),
  qty       integer not null check (qty between 1 and 50),
  note      text not null default '' check (char_length(note) <= 200)
);
create index if not exists order_lines_order_idx on public.order_lines (order_id);

alter table public.order_settings enable row level security;
alter table public.orders         enable row level security;
alter table public.order_lines    enable row level security;
revoke all on public.order_settings, public.orders, public.order_lines from anon, authenticated;

-- ---------------------------------------------------------
-- مساعدات
-- ---------------------------------------------------------
-- وحدة الطلبات مفعّلة للمقهى (بدون شرط عضوية: للزبون)
create or replace function private.orders_on(p_cafe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (s.modules ? 'orders') and private.sub_state(s.ends_at) in ('active', 'grace')
                   from public.subscriptions s where s.cafe_id = p_cafe), false);
$$;

-- إعدادات الطلب (أو الافتراضي إذا لسا ما انحفظت)
create or replace function private.order_cfg(p_cafe uuid) returns public.order_settings
language sql stable security definer set search_path = '' as $$
  select coalesce((select s from public.order_settings s where s.cafe_id = p_cafe),
                  row(p_cafe, 10, true, true, now())::public.order_settings);
$$;

-- عضو بالمقهى وعنده وحدة الطلبات أو المطبخ
create or replace function private.orders_assert_staff(p_cafe uuid, p_need_orders boolean) returns public.cafe_role
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe);
begin
  if v_role is null then raise exception 'ما عندك صلاحية على هالمقهى'; end if;
  if p_need_orders and not private.has_module(p_cafe, 'orders') then
    raise exception 'أداة الطلبات مو مفعّلة أو الاشتراك منتهي (بياناتك محفوظة)';
  end if;
  if not (private.has_module(p_cafe, 'orders') or private.has_module(p_cafe, 'kitchen')) then
    raise exception 'أداة الطلبات مو مفعّلة أو الاشتراك منتهي (بياناتك محفوظة)';
  end if;
  return v_role;
end;
$$;

-- الطلب مع أصنافه (للموظفين: فيه الجوال)
create or replace function private.order_json(p_id bigint, p_private boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', o.id, 'no', o.no, 'kind', o.kind, 'table', o.table_no, 'name', o.customer_name,
      'phone', case when p_private then o.customer_phone else '' end, 'note', o.note, 'source', o.source,
      'status', o.status, 'total', o.total, 'created_at', o.created_at, 'ready_at', o.ready_at,
      'cancel_reason', o.cancel_reason,
      'lines', (select coalesce(jsonb_agg(jsonb_build_object('name', l.name, 'price', l.price, 'qty', l.qty, 'note', l.note) order by l.id), '[]'::jsonb)
                from public.order_lines l where l.order_id = o.id))
  from public.orders o where o.id = p_id;
$$;

-- إشارة «تغيّرت الطلبات» للموظفين، وحالة الطلب للزبون (أي فشل هون ما بيوقف الحفظ)
create or replace function private.orders_ping(p_cafe uuid, p_token uuid, p_status public.order_status) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'orders:' || p_cafe::text, false);
  if p_token is not null then
    perform realtime.send(jsonb_build_object('status', p_status), 'status', 'order:' || p_token::text, false);
  end if;
exception when others then null;
end;
$$;

-- إنشاء الطلب: يتحقق من الأصناف ويحسب السعر من القاعدة
create or replace function private.create_order(p_cafe uuid, p_kind text, p_table integer, p_name text, p_phone text,
  p_note text, p_lines jsonb, p_source text) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Asia/Damascus')::date;
  v_no integer; v_total bigint; v_o public.orders; r record;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'الطلب فاضي. اختار أصناف من المنيو';
  end if;
  if jsonb_array_length(p_lines) > 30 then raise exception 'الطلب كبير كتير (أكتر من 30 صنف)'; end if;
  for r in select e from jsonb_array_elements(p_lines) e loop
    if jsonb_typeof(r.e) <> 'object' or coalesce(r.e->>'id', '') !~ '^[0-9]{1,15}$'
       or coalesce(r.e->>'qty', '') !~ '^[0-9]{1,2}$' or (r.e->>'qty')::int not between 1 and 50
       or char_length(coalesce(r.e->>'note', '')) > 200 then
      raise exception 'بيانات الطلب غير صالحة';
    end if;
  end loop;
  for r in select i.id, i.name, i.available from jsonb_array_elements(p_lines) e
           left join public.menu_items i on i.id = (e->>'id')::bigint and i.cafe_id = p_cafe loop
    if r.id is null then raise exception 'في صنف ما عاد موجود بالمنيو. حدّث الصفحة وجرّب مرة ثانية'; end if;
    if not r.available then raise exception '«%» نفد هلق. شيله من الطلب وجرّب مرة ثانية', r.name; end if;
  end loop;

  select sum(i.price::bigint * (e->>'qty')::int) into v_total
    from jsonb_array_elements(p_lines) e join public.menu_items i on i.id = (e->>'id')::bigint and i.cafe_id = p_cafe;

  -- رقم الطلب اليومي: قفل للمقهى حتى ما يطلع رقمين متشابهين
  perform pg_advisory_xact_lock(hashtextextended('orders:' || p_cafe::text, 0));
  select coalesce(max(no), 0) + 1 into v_no from public.orders where cafe_id = p_cafe and day = v_day;

  insert into public.orders (cafe_id, day, no, kind, table_no, customer_name, customer_phone, note, source, total)
  values (p_cafe, v_day, v_no, p_kind, case when p_kind = 'table' then p_table end,
          left(regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g'), 40),
          coalesce(p_phone, ''), left(btrim(coalesce(p_note, '')), 200), p_source, v_total)
  returning * into v_o;

  insert into public.order_lines (order_id, item_id, name, price, qty, note)
  select v_o.id, i.id, i.name, i.price, (e->>'qty')::int, left(btrim(coalesce(e->>'note', '')), 200)
    from jsonb_array_elements(p_lines) with ordinality t(e, n)
    join public.menu_items i on i.id = (e->>'id')::bigint and i.cafe_id = p_cafe
   order by t.n;

  perform private.orders_ping(p_cafe, v_o.token, v_o.status);
  return v_o;
end;
$$;

revoke all on function private.orders_on(uuid), private.order_cfg(uuid), private.orders_assert_staff(uuid, boolean),
  private.order_json(bigint, boolean), private.orders_ping(uuid, uuid, public.order_status),
  private.create_order(uuid, text, integer, text, text, text, jsonb, text) from public;

-- ---------------------------------------------------------
-- للزبون (بدون تسجيل دخول)
-- ---------------------------------------------------------
create or replace function public.public_place_order(p_slug text, p_kind text, p_table integer, p_name text,
  p_phone text, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cafe uuid; v_cfg public.order_settings; v_phone text := ''; v_o public.orders;
begin
  select id into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe is null or not private.orders_on(v_cafe) or not private.has_menu_public(v_cafe) then
    raise exception 'الطلب من المنيو مو متاح هلق. اطلب من الموظف';
  end if;
  v_cfg := private.order_cfg(v_cafe);
  if not v_cfg.accepting then raise exception 'المقهى موقّف استقبال الطلبات من المنيو هلق. اطلب من الموظف'; end if;

  if p_kind = 'table' then
    if p_table is null or p_table not between 1 and v_cfg.tables then
      raise exception 'رقم الطاولة غير معروف. امسح الكود الموجود على طاولتك';
    end if;
    if (select count(*) from public.orders where cafe_id = v_cafe and kind = 'table' and table_no = p_table
          and status = 'new' and created_at > now() - interval '15 minutes') >= 3 then
      raise exception 'عندك طلبات لسا ما انقبلت. استنى شوي أو نادي الموظف';
    end if;
  elsif p_kind = 'takeaway' then
    if not v_cfg.takeaway then raise exception 'السفري من المنيو مو متاح هلق. اطلب من الموظف'; end if;
    if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك'; end if;
    v_phone := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
    if v_phone !~ '^09[0-9]{8}$' then raise exception 'رقم الجوال لازم يبلّش بـ09 ويكون ١٠ أرقام'; end if;
    if (select count(*) from public.orders where cafe_id = v_cafe and customer_phone = v_phone
          and created_at > now() - interval '15 minutes') >= 3 then
      raise exception 'بعتت طلبات كتير بوقت قصير. استنى شوي أو اتصل بالمقهى';
    end if;
  else
    raise exception 'نوع الطلب غير صالح';
  end if;
  -- حماية من الإغراق: حد أعلى لطلبات الزبائن بالمقهى كل ١٠ دقايق
  if (select count(*) from public.orders where cafe_id = v_cafe and source = 'customer'
        and created_at > now() - interval '10 minutes') >= 80 then
    raise exception 'في ضغط طلبات هلق. اطلب من الموظف مباشرة';
  end if;

  v_o := private.create_order(v_cafe, p_kind, p_table, case when p_kind = 'takeaway' then p_name else '' end,
                              v_phone, '', p_lines, 'customer');
  return private.order_json(v_o.id, false) || jsonb_build_object('token', v_o.token);
end;
$$;

-- الزبون بيتابع طلبه بالرمز (آخر ٢٤ ساعة بس)
create or replace function public.public_order_status(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select private.order_json(o.id, false) from public.orders o
                    where o.token = p_token and o.created_at > now() - interval '24 hours'),
                  jsonb_build_object('found', false));
$$;

-- المنيو العام نفسه + معلومات الطلب (بيستبدل نسخة pv_0005 بنفس التوقيع)
create or replace function private.has_menu_public(p_cafe uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select (s.modules ? 'menu') and private.sub_state(s.ends_at) in ('active', 'grace')
                   from public.subscriptions s where s.cafe_id = p_cafe), false);
$$;
revoke all on function private.has_menu_public(uuid) from public;

create or replace function public.public_menu(p_slug text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_cafe public.cafes; v_cfg public.order_settings; v_orders boolean;
begin
  select * into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe.id is null then return jsonb_build_object('found', false); end if;
  if not private.has_menu_public(v_cafe.id) then
    return jsonb_build_object('found', true, 'open', false, 'cafe', jsonb_build_object('name', v_cafe.name));
  end if;
  v_cfg := private.order_cfg(v_cafe.id);
  v_orders := private.orders_on(v_cafe.id) and v_cfg.accepting;
  return jsonb_build_object('found', true, 'open', true,
    'cafe', jsonb_build_object('id', v_cafe.id, 'name', v_cafe.name, 'logo', v_cafe.logo_url, 'color', v_cafe.brand_color),
    'ordering', jsonb_build_object('on', v_orders, 'tables', case when v_orders then v_cfg.tables else 0 end,
                                   'takeaway', v_orders and v_cfg.takeaway),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'description', i.description,
                    'price', i.price, 'image', i.image_path, 'available', i.available) order by i.sort, i.id), '[]'::jsonb)
                  from public.menu_items i where i.category_id = c.id))
      order by c.sort, c.id) from public.menu_categories c where c.cafe_id = v_cafe.id), '[]'::jsonb));
end;
$$;

-- ---------------------------------------------------------
-- للموظفين (مسجّل دخول)
-- ---------------------------------------------------------
-- لوحة الطلبات: 'active' = الشغّالة (جديد/عم يتحضّر/جاهز)، 'today' = كل طلبات اليوم
create or replace function public.orders_board(p_cafe uuid, p_scope text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
        v_day date := (now() at time zone 'Asia/Damascus')::date; v_cfg public.order_settings := private.order_cfg(p_cafe);
begin
  if p_scope not in ('active', 'today') then raise exception 'نطاق غير صالح'; end if;
  return jsonb_build_object('role', v_role,
    'settings', jsonb_build_object('tables', v_cfg.tables, 'accepting', v_cfg.accepting, 'takeaway', v_cfg.takeaway),
    'orders', coalesce((select jsonb_agg(private.order_json(x.id, true) order by x.created_at)
      from (select o.id, o.created_at from public.orders o where o.cafe_id = p_cafe and (
              (p_scope = 'active' and o.status in ('new', 'preparing', 'ready'))
           or (p_scope = 'today' and o.day = v_day))
            order by o.created_at desc limit 300) x), '[]'::jsonb));
end;
$$;

create or replace function public.order_set_status(p_cafe uuid, p_id bigint, p_status text, p_reason text default '')
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, false);
        v_o public.orders; v_to public.order_status;
begin
  if p_status not in ('new', 'preparing', 'ready', 'done', 'cancelled') then raise exception 'حالة غير صالحة'; end if;
  v_to := p_status::public.order_status;
  select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب مو موجود'; end if;
  if v_o.status = v_to then return private.order_json(v_o.id, true); end if;
  -- المطبخ: تحضير وجاهز بس. الإلغاء والتسليم للكاشير (أو المطبخ إذا ما في وحدة طلبات)
  if v_role = 'kitchen' and v_to not in ('preparing', 'ready') then raise exception 'المطبخ بيحضّر بس. التسليم والإلغاء من الكاشير'; end if;
  if v_to in ('done', 'cancelled') and not private.has_module(p_cafe, 'orders') then raise exception 'التسليم والإلغاء من شاشة الطلبات'; end if;
  if not (
       (v_o.status = 'new'       and v_to in ('preparing', 'ready', 'done', 'cancelled'))
    or (v_o.status = 'preparing' and v_to in ('ready', 'done', 'cancelled', 'new'))
    or (v_o.status = 'ready'     and v_to in ('done', 'preparing', 'cancelled'))
    or (v_o.status = 'done'      and v_to = 'ready')) then
    raise exception 'ما بيصير ينتقل الطلب لهالحالة';
  end if;
  if v_to = 'cancelled' and char_length(btrim(coalesce(p_reason, ''))) > 120 then raise exception 'سبب الإلغاء طويل'; end if;
  update public.orders set status = v_to, updated_at = now(),
    ready_at = case when v_to = 'ready' then now() when v_to in ('new', 'preparing') then null else ready_at end,
    cancel_reason = case when v_to = 'cancelled' then btrim(coalesce(p_reason, '')) else '' end
  where id = v_o.id;
  perform private.orders_ping(p_cafe, v_o.token, v_to);
  return private.order_json(v_o.id, true);
end;
$$;

-- طلب من الكاونتر أو لطاولة (الموظف)
create or replace function public.staff_place_order(p_cafe uuid, p_kind text, p_table integer, p_name text,
  p_note text, p_lines jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.orders_assert_staff(p_cafe, true); v_o public.orders;
begin
  if v_role = 'kitchen' then raise exception 'إدخال الطلبات من الكاشير'; end if;
  if p_kind not in ('table', 'takeaway', 'counter') then raise exception 'نوع الطلب غير صالح'; end if;
  if p_kind = 'table' and (p_table is null or p_table not between 1 and 200) then raise exception 'اختار رقم الطاولة'; end if;
  if char_length(btrim(coalesce(p_name, ''))) > 40 then raise exception 'الاسم طويل'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  v_o := private.create_order(p_cafe, p_kind, p_table, p_name, '', p_note, p_lines, 'staff');
  return private.order_json(v_o.id, true);
end;
$$;

create or replace function public.order_settings_save(p_cafe uuid, p_tables integer, p_accepting boolean, p_takeaway boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.orders_assert_staff(p_cafe, true);
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then
    raise exception 'إعدادات الطلبات للمالك أو المدير فقط';
  end if;
  if p_tables is null or p_tables not between 0 and 200 then raise exception 'عدد الطاولات من 0 لـ 200'; end if;
  insert into public.order_settings (cafe_id, tables, accepting, takeaway, updated_at)
  values (p_cafe, p_tables, coalesce(p_accepting, true), coalesce(p_takeaway, true), now())
  on conflict (cafe_id) do update set tables = excluded.tables, accepting = excluded.accepting,
    takeaway = excluded.takeaway, updated_at = now();
  perform private.menu_ping(p_cafe);   -- المنيو المفتوح عند الزبائن بيعرف إذا الطلب انفتح أو تسكّر
  perform private.orders_ping(p_cafe, null, null);
end;
$$;

-- الصلاحيات
revoke all on function public.public_place_order(text, text, integer, text, text, jsonb), public.public_order_status(uuid),
  public.orders_board(uuid, text), public.order_set_status(uuid, bigint, text, text),
  public.staff_place_order(uuid, text, integer, text, text, jsonb), public.order_settings_save(uuid, integer, boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.public_place_order(text, text, integer, text, text, jsonb), public.public_order_status(uuid)
  to anon, authenticated;
grant execute on function public.orders_board(uuid, text), public.order_set_status(uuid, bigint, text, text),
  public.staff_place_order(uuid, text, integer, text, text, jsonb), public.order_settings_save(uuid, integer, boolean, boolean)
  to authenticated;
