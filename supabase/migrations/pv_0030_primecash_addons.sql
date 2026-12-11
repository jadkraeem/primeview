-- =========================================================
-- pv_0030 — برايم كاش: إضافات حسب نوع النشاط
-- 1) دليل الإضافات وأسعارها في pv_content.data.primecash.addons (يعدّله المدير من صفحة الإعدادات)
-- 2) طلب اشتراك برايم كاش: pc_submit_request (نوع النشاط + الإضافات) ← pv_orders.kind
-- 3) التفعيل يضبط نوع النشاط تلقائياً من الطلب
-- 4) أربع إضافات: العملاء والديون (credit)، الطلبات المسبقة والتوصيل (preorders)،
--    الموردون والمشتريات (suppliers)، الطلاب والأقساط (school)
-- لا حذف لأي بيانات: الإلغاء بعلامة voided_at مع السبب.
-- =========================================================

-- ---------- 1) الدليل الافتراضي (يُكتب مرة واحدة إذا لم يوجد) ----------
update public.pv_content
set data = jsonb_set(data, '{primecash}', coalesce(data -> 'primecash', '{}'::jsonb) || jsonb_build_object(
  'tagline', coalesce(data #>> '{primecash,tagline}', 'نظام البيع والمحاسبة لأعمالك'),
  'notice', coalesce(data #>> '{primecash,notice}', ''),
  'kinds', coalesce(data #> '{primecash,kinds}', '{"cafe":true,"restaurant":true,"shop":true,"flowers":true,"warehouse":true,"school":true}'::jsonb),
  'addons', coalesce(data #> '{primecash,addons}', $j$[
    {"id":"menu","name":"الأصناف والأسعار","desc":"قائمة أصنافك وأسعارها، تعدّلها بنفسك","group":"الأساس","setup":40,"monthly":6,"locked":true,"kinds":["cafe","restaurant","shop","flowers","warehouse","school"],"requires":[]},
    {"id":"orders","name":"البيع والكاشير","desc":"شاشة بيع سريعة، تعمل حتى عند انقطاع الإنترنت القصير","group":"الأساس","setup":60,"monthly":10,"locked":true,"kinds":["cafe","restaurant","shop","flowers","warehouse"],"requires":["menu"]},
    {"id":"accounting","name":"المحاسبة والورديات","desc":"الصندوق والمصاريف والتقارير والرواتب","group":"الأساس","setup":40,"monthly":7,"locked":true,"kinds":["cafe","restaurant","shop","flowers","warehouse","school"],"requires":["menu"]},
    {"id":"kitchen","name":"شاشة المطبخ","desc":"تنبيه صوتي وتتبّع حالة كل طلب","group":"المطعم والمقهى","setup":30,"monthly":5,"kinds":["cafe","restaurant"],"requires":["orders"]},
    {"id":"loyalty","name":"بطاقة الولاء","desc":"أختام رقمية تشجّع الزبون على العودة","group":"الزبائن","setup":25,"monthly":2,"kinds":["cafe","restaurant","shop","flowers"],"requires":["menu"]},
    {"id":"credit","name":"العملاء والديون","desc":"البيع بالدَّين، ورصيد كل عميل، وتسجيل ما يسدّده","group":"الزبائن","setup":25,"monthly":4,"kinds":["cafe","restaurant","shop","flowers","warehouse"],"requires":["accounting"]},
    {"id":"preorders","name":"الطلبات المسبقة والتوصيل","desc":"طلب بموعد تسليم، وعنوان توصيل، ورسالة بطاقة الإهداء، والعربون","group":"الطلبات","setup":30,"monthly":5,"kinds":["flowers","restaurant","cafe","shop"],"requires":["accounting"]},
    {"id":"suppliers","name":"الموردون والمشتريات","desc":"فواتير الشراء، وما دفعته لكل مورد، وما بقي له","group":"المخزون","setup":30,"monthly":5,"kinds":["cafe","restaurant","shop","flowers","warehouse"],"requires":["accounting"]},
    {"id":"inventory","name":"المخزون والجرد","desc":"كميات المواد، والخصم التلقائي عند البيع، والجرد","group":"المخزون","setup":25,"monthly":4,"kinds":["cafe","restaurant","shop","flowers","warehouse"],"requires":["accounting"]},
    {"id":"school","name":"الطلاب والأقساط","desc":"الطلاب وأولياء الأمور والصفوف، والأقساط والإيصالات والمتأخرات","group":"المدرسة","setup":60,"monthly":10,"locked":true,"kinds":["school"],"requires":["accounting"]},
    {"id":"ai","name":"المساعد الذكي","desc":"يجيب عن المبيعات والأرقام بالعربية","group":"الإدارة","setup":15,"monthly":2,"kinds":["cafe","restaurant","shop","flowers","warehouse","school"],"requires":["accounting"]},
    {"id":"branch","name":"فرع إضافي","desc":"فرع بنظام موحّد وتقارير مجمّعة","group":"الإدارة","setup":150,"monthly":15,"max":4,"unit":"فرع","kinds":["cafe","restaurant","shop","flowers","warehouse","school"],"requires":["accounting"]}
  ]$j$::jsonb)
))
where id = 1;

-- ---------- 2) نوع النشاط في الطلب، والوحدات المقبولة ----------
alter table public.pv_orders add column if not exists kind text
  check (kind is null or kind in ('cafe','restaurant','shop','flowers','warehouse','school'));

-- الوحدة مقبولة إذا كانت في حاسبة الموقع أو في دليل برايم كاش
create or replace function private.check_modules(p jsonb)
returns void language plpgsql stable set search_path = '' as $$
declare v_mods jsonb; k text; m jsonb; q numeric;
begin
  if jsonb_typeof(p) is distinct from 'object' or p = '{}'::jsonb then raise exception 'الوحدات غير صالحة'; end if;
  select coalesce(data -> 'builder' -> 'modules', '[]'::jsonb) || coalesce(data #> '{primecash,addons}', '[]'::jsonb)
    into v_mods from public.pv_content where id = 1;
  if v_mods is null or v_mods = '[]'::jsonb then raise exception 'الحاسبة غير مفعّلة حالياً'; end if;
  for k in select jsonb_object_keys(p) loop
    m := null;
    select x into m from jsonb_array_elements(v_mods) x where x ->> 'id' = k limit 1;
    if m is null then raise exception 'وحدة غير معروفة: %', k; end if;
    if jsonb_typeof(p -> k) <> 'number' then raise exception 'العدد غير صالح'; end if;
    q := (p -> k)::text::numeric;
    if q <> trunc(q) or q < 1 or q > greatest(coalesce((m ->> 'max')::integer, 0), 1) then raise exception 'العدد غير صالح'; end if;
  end loop;
end;
$$;

-- طلب اشتراك من صفحة التسجيل في برايم كاش (للزوار)؛ الأسعار تُحسب هنا لا في المتصفح
create or replace function public.pc_submit_request(p_name text, p_phone text, p_business text, p_kind text, p_selection jsonb, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pc jsonb; v_mods jsonb; v_m jsonb; v_key text; v_req text; v_qty numeric; v_max integer;
  v_setup numeric := 0; v_monthly numeric := 0; v_items jsonb := '[]'::jsonb; v_digits text; v_ref text;
begin
  p_name := btrim(coalesce(p_name, '')); p_phone := btrim(coalesce(p_phone, ''));
  p_business := btrim(coalesce(p_business, '')); p_note := btrim(coalesce(p_note, ''));
  v_digits := regexp_replace(p_phone, '\D', '', 'g');
  if char_length(p_name) not between 2 and 80 then raise exception 'الاسم غير صالح'; end if;
  if char_length(v_digits) < 7 or char_length(p_phone) > 30 then raise exception 'رقم الجوال غير صالح'; end if;
  if char_length(p_business) not between 2 and 80 then raise exception 'اكتب اسم نشاطك'; end if;
  if char_length(p_note) > 600 then raise exception 'الملاحظة أطول من المسموح'; end if;
  if jsonb_typeof(p_selection) is distinct from 'object' then raise exception 'الاختيار غير صالح'; end if;
  if (select count(*) from jsonb_object_keys(p_selection)) not between 1 and 40 then raise exception 'اختر إضافة واحدة على الأقل'; end if;

  select data -> 'primecash' into v_pc from public.pv_content where id = 1;
  if coalesce((v_pc #>> array['kinds', p_kind])::boolean, false) is not true then raise exception 'نوع النشاط غير متاح حالياً'; end if;
  select coalesce(jsonb_agg(m), '[]'::jsonb) into v_mods
    from jsonb_array_elements(coalesce(v_pc -> 'addons', '[]'::jsonb)) m where (m -> 'kinds') ? p_kind;
  if v_mods = '[]'::jsonb then raise exception 'لا توجد إضافات لهذا النوع حالياً'; end if;

  if (select count(*) from public.pv_orders where created_at > now() - interval '1 hour'
        and regexp_replace(phone, '\D', '', 'g') = v_digits) >= 3 then
    raise exception 'وصلنا طلبك سابقاً وسنتواصل معك قريباً';
  end if;
  if (select count(*) from public.pv_orders where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'الخدمة مشغولة حالياً، حاول بعد قليل';
  end if;

  for v_key in select jsonb_object_keys(p_selection) loop
    v_m := null;
    select m into v_m from jsonb_array_elements(v_mods) m where m ->> 'id' = v_key limit 1;
    if v_m is null then raise exception 'إضافة غير معروفة لهذا النوع'; end if;
    if jsonb_typeof(p_selection -> v_key) <> 'number' then raise exception 'العدد غير صالح'; end if;
    v_qty := (p_selection -> v_key)::text::numeric;
    v_max := coalesce((v_m ->> 'max')::integer, 0);
    if v_qty <> trunc(v_qty) or v_qty < 1 or v_qty > greatest(v_max, 1) then raise exception 'العدد غير صالح'; end if;
    for v_req in select jsonb_array_elements_text(coalesce(v_m -> 'requires', '[]'::jsonb)) loop
      if not (p_selection ? v_req) then raise exception 'اختيارك ناقص: «%» يحتاج إضافة أخرى', v_m ->> 'name'; end if;
    end loop;
    v_setup := v_setup + coalesce((v_m ->> 'setup')::numeric, 0) * v_qty;
    v_monthly := v_monthly + coalesce((v_m ->> 'monthly')::numeric, 0) * v_qty;
    v_items := v_items || jsonb_build_array(jsonb_build_object('id', v_key, 'name', v_m ->> 'name', 'qty', v_qty,
      'setup', coalesce((v_m ->> 'setup')::numeric, 0), 'monthly', coalesce((v_m ->> 'monthly')::numeric, 0)));
  end loop;
  if exists (select 1 from jsonb_array_elements(v_mods) m where (m ->> 'locked') = 'true' and not (p_selection ? (m ->> 'id'))) then
    raise exception 'اختيارك ناقص: الإضافات الأساسية مطلوبة';
  end if;

  insert into public.pv_orders (name, phone, business, note, selection, items, setup, monthly, kind)
  values (p_name, p_phone, p_business, p_note, p_selection, v_items, round(v_setup)::integer, round(v_monthly)::integer, p_kind)
  returning ref into v_ref;
  return jsonb_build_object('ref', v_ref, 'setup', round(v_setup)::integer, 'monthly', round(v_monthly)::integer);
end;
$$;
revoke all on function public.pc_submit_request(text,text,text,text,jsonb,text) from public;
grant execute on function public.pc_submit_request(text,text,text,text,jsonb,text) to anon, authenticated;

-- ---------- 3) التفعيل: نوع النشاط من الطلب ----------
create or replace function private.claim_activation_core(p_code text, p_user uuid, p_cafe_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_ac public.activation_codes; v_cafe uuid; v_slug text; v_kind text;
begin
  p_cafe_name := btrim(coalesce(p_cafe_name, ''));
  if p_user is null then raise exception 'يجب تسجيل الدخول'; end if;
  if char_length(p_cafe_name) not between 2 and 80 then raise exception 'اسم النشاط غير صالح'; end if;
  select * into v_ac from public.activation_codes where code_hash = private.code_hash(p_code) for update;
  if v_ac.id is null or v_ac.used_at is not null or v_ac.expires_at <= now() then
    raise exception 'رمز التفعيل غير صالح أو مستخدم';
  end if;
  if exists (select 1 from public.cafe_members where user_id = p_user and role = 'owner') then
    raise exception 'هذا الحساب مرتبط بنشاط مفعّل. تواصل معنا لإضافة نشاط آخر';
  end if;
  select coalesce(kind, 'cafe') into v_kind from public.pv_orders where id = v_ac.order_id;
  loop
    v_slug := 'cafe-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    exit when not exists (select 1 from public.cafes where slug = v_slug);
  end loop;
  insert into public.cafes (slug, name, kind) values (v_slug, p_cafe_name, coalesce(v_kind, 'cafe')) returning id into v_cafe;
  insert into public.cafe_members (cafe_id, user_id, role) values (v_cafe, p_user, 'owner');
  insert into public.subscriptions (cafe_id, modules, starts_at, ends_at, order_id)
  values (v_cafe, v_ac.modules, now(), now() + make_interval(months => v_ac.months), v_ac.order_id);
  update public.activation_codes set used_at = now(), cafe_id = v_cafe where id = v_ac.id;
  return jsonb_build_object('cafe_id', v_cafe);
end;
$$;

-- ---------- 4) فحص مشترك للإضافات ----------
-- يعيد دور المستخدم؛ المطبخ ممنوع؛ p_boss = المالك والمدير فقط
create or replace function private.pc_assert(p_cafe uuid, p_module text, p_boss boolean default false)
returns public.cafe_role language plpgsql stable security definer set search_path = '' as $$
declare r public.cafe_role := private.member_role(p_cafe);
begin
  if r is null or r = 'kitchen' then raise exception 'ليست لديك صلاحية على هذا النشاط'; end if;
  if not private.has_module(p_cafe, p_module) then raise exception 'هذه الأداة ليست ضمن اشتراكك'; end if;
  if p_boss and r not in ('owner', 'manager') then raise exception 'هذه العملية للمالك أو المدير فقط'; end if;
  return r;
end;
$$;
revoke all on function private.pc_assert(uuid, text, boolean) from public;

-- ---------- 4أ) العملاء والديون ----------
create table if not exists public.pc_customers (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id),
  name text not null check (char_length(name) between 2 and 80),
  phone text not null default '' check (char_length(phone) <= 30),
  note text not null default '' check (char_length(note) <= 200),
  credit_limit bigint check (credit_limit is null or credit_limit >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists pc_customers_cafe on public.pc_customers(cafe_id);
create table if not exists public.pc_ledger (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id),
  customer_id bigint not null references public.pc_customers(id),
  kind text not null check (kind in ('debt', 'payment')),
  amount bigint not null check (amount between 1 and 1000000000000),
  note text not null default '' check (char_length(note) <= 200),
  at timestamptz not null default now(),
  by_name text not null default '',
  client_ref uuid,
  voided_at timestamptz, void_reason text,
  unique (cafe_id, client_ref)
);
create index if not exists pc_ledger_customer on public.pc_ledger(customer_id, at desc);
alter table public.pc_customers enable row level security;
alter table public.pc_ledger enable row level security;

create or replace function public.credit_list(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.cafe_role := private.pc_assert(p_cafe, 'credit');
begin
  return jsonb_build_object('role', r, 'customers', coalesce((
    select jsonb_agg(x order by x.balance desc, x.name) from (
      select c.id, c.name, c.phone, c.note, c.credit_limit, c.active,
        coalesce(sum(case when l.kind = 'debt' then l.amount else -l.amount end) filter (where l.voided_at is null), 0)::bigint as balance,
        max(l.at) filter (where l.voided_at is null) as last_at
      from public.pc_customers c left join public.pc_ledger l on l.customer_id = c.id
      where c.cafe_id = p_cafe group by c.id) x), '[]'::jsonb));
end;
$$;

create or replace function public.credit_moves(p_cafe uuid, p_customer bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.pc_assert(p_cafe, 'credit');
  return coalesce((select jsonb_agg(to_jsonb(l) - 'cafe_id' - 'client_ref' order by l.at desc)
    from public.pc_ledger l where l.cafe_id = p_cafe and l.customer_id = p_customer), '[]'::jsonb);
end;
$$;

create or replace function public.credit_save_customer(p_cafe uuid, p_id bigint, p_c jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_lim bigint := nullif(p_c ->> 'credit_limit', '')::bigint;
begin
  perform private.pc_assert(p_cafe, 'credit');
  if p_id is null then
    insert into public.pc_customers (cafe_id, name, phone, note, credit_limit)
    values (p_cafe, btrim(p_c ->> 'name'), btrim(coalesce(p_c ->> 'phone', '')), btrim(coalesce(p_c ->> 'note', '')), v_lim)
    returning id into v_id;
  else
    update public.pc_customers set name = btrim(p_c ->> 'name'), phone = btrim(coalesce(p_c ->> 'phone', '')),
      note = btrim(coalesce(p_c ->> 'note', '')), credit_limit = v_lim, active = coalesce((p_c ->> 'active')::boolean, active)
    where id = p_id and cafe_id = p_cafe returning id into v_id;
    if v_id is null then raise exception 'العميل غير موجود'; end if;
  end if;
  perform private.audit(p_cafe, case when p_id is null then 'إضافة عميل' else 'تعديل عميل' end, btrim(p_c ->> 'name'), '');
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.credit_move(p_ref uuid, p_cafe uuid, p_customer bigint, p_kind text, p_amount bigint, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_c public.pc_customers; v_bal bigint; v_id bigint;
begin
  perform private.pc_assert(p_cafe, 'credit');
  select id into v_id from public.pc_ledger where cafe_id = p_cafe and client_ref = p_ref;
  if v_id is not null then return jsonb_build_object('id', v_id); end if;
  select * into v_c from public.pc_customers where id = p_customer and cafe_id = p_cafe;
  if v_c.id is null then raise exception 'العميل غير موجود'; end if;
  if p_kind not in ('debt', 'payment') then raise exception 'نوع الحركة غير صالح'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'اكتب المبلغ'; end if;
  select coalesce(sum(case when kind = 'debt' then amount else -amount end), 0) into v_bal
    from public.pc_ledger where customer_id = p_customer and voided_at is null;
  if p_kind = 'debt' and not v_c.active then raise exception 'هذا العميل موقوف عن الدَّين'; end if;
  if p_kind = 'debt' and v_c.credit_limit is not null and v_bal + p_amount > v_c.credit_limit then
    raise exception 'يتجاوز سقف الدَّين لهذا العميل (الرصيد الحالي %)', v_bal;
  end if;
  if p_kind = 'payment' and p_amount > v_bal then raise exception 'المبلغ أكبر من الدَّين المتبقي (%)', v_bal; end if;
  insert into public.pc_ledger (cafe_id, customer_id, kind, amount, note, by_name, client_ref)
  values (p_cafe, p_customer, p_kind, p_amount, btrim(coalesce(p_note, '')), coalesce(private.my_name(p_cafe), ''), p_ref)
  returning id into v_id;
  perform private.audit(p_cafe, case when p_kind = 'debt' then 'دَين على عميل' else 'تسديد من عميل' end, v_c.name, p_amount::text);
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.credit_void(p_cafe uuid, p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_n text;
begin
  perform private.pc_assert(p_cafe, 'credit', true);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'اكتب سبب الإلغاء'; end if;
  update public.pc_ledger set voided_at = now(), void_reason = btrim(p_reason)
  where id = p_id and cafe_id = p_cafe and voided_at is null returning (select name from public.pc_customers where id = customer_id) into v_n;
  if v_n is null then raise exception 'الحركة غير موجودة أو ملغاة'; end if;
  perform private.audit(p_cafe, 'إلغاء حركة دَين', v_n, btrim(p_reason));
end;
$$;

-- ---------- 4ب) الطلبات المسبقة والتوصيل ----------
create table if not exists public.pc_preorders (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  phone text not null default '' check (char_length(phone) <= 30),
  due_at timestamptz not null,
  delivery boolean not null default false,
  address text not null default '' check (char_length(address) <= 300),
  recipient text not null default '' check (char_length(recipient) <= 80),
  card_message text not null default '' check (char_length(card_message) <= 400),
  details text not null check (char_length(details) between 2 and 1000),
  total bigint not null default 0 check (total >= 0),
  deposit bigint not null default 0 check (deposit >= 0),
  status text not null default 'new' check (status in ('new', 'ready', 'done', 'cancelled')),
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now(),
  created_by_name text not null default '',
  check (deposit <= total or total = 0)
);
create index if not exists pc_preorders_due on public.pc_preorders(cafe_id, due_at);
alter table public.pc_preorders enable row level security;

create or replace function public.preorders_list(p_cafe uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.pc_assert(p_cafe, 'preorders');
  return coalesce((select jsonb_agg(to_jsonb(o) - 'cafe_id' order by o.due_at)
    from public.pc_preorders o where o.cafe_id = p_cafe
      and (o.due_at at time zone 'Asia/Damascus')::date between p_from and p_to), '[]'::jsonb);
end;
$$;

create or replace function public.preorder_save(p_cafe uuid, p_id bigint, p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint; v_due timestamptz := (p ->> 'due_at')::timestamptz;
begin
  perform private.pc_assert(p_cafe, 'preorders');
  if v_due is null then raise exception 'حدّد موعد التسليم'; end if;
  if coalesce((p ->> 'delivery')::boolean, false) and char_length(btrim(coalesce(p ->> 'address', ''))) < 3 then raise exception 'اكتب عنوان التوصيل'; end if;
  if p_id is null then
    if v_due < now() - interval '1 hour' then raise exception 'موعد التسليم مضى'; end if;
    insert into public.pc_preorders (cafe_id, customer_name, phone, due_at, delivery, address, recipient, card_message, details, total, deposit, note, created_by_name)
    values (p_cafe, btrim(p ->> 'customer_name'), btrim(coalesce(p ->> 'phone', '')), v_due, coalesce((p ->> 'delivery')::boolean, false),
      btrim(coalesce(p ->> 'address', '')), btrim(coalesce(p ->> 'recipient', '')), btrim(coalesce(p ->> 'card_message', '')),
      btrim(p ->> 'details'), coalesce((p ->> 'total')::bigint, 0), coalesce((p ->> 'deposit')::bigint, 0), btrim(coalesce(p ->> 'note', '')),
      coalesce(private.my_name(p_cafe), ''))
    returning id into v_id;
  else
    update public.pc_preorders set customer_name = btrim(p ->> 'customer_name'), phone = btrim(coalesce(p ->> 'phone', '')), due_at = v_due,
      delivery = coalesce((p ->> 'delivery')::boolean, false), address = btrim(coalesce(p ->> 'address', '')), recipient = btrim(coalesce(p ->> 'recipient', '')),
      card_message = btrim(coalesce(p ->> 'card_message', '')), details = btrim(p ->> 'details'), total = coalesce((p ->> 'total')::bigint, 0),
      deposit = coalesce((p ->> 'deposit')::bigint, 0), note = btrim(coalesce(p ->> 'note', ''))
    where id = p_id and cafe_id = p_cafe and status in ('new', 'ready') returning id into v_id;
    if v_id is null then raise exception 'الطلب غير موجود أو أُغلق'; end if;
  end if;
  perform private.audit(p_cafe, case when p_id is null then 'طلب مسبق جديد' else 'تعديل طلب مسبق' end, btrim(p ->> 'customer_name'), '');
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.preorder_status(p_cafe uuid, p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.cafe_role := private.pc_assert(p_cafe, 'preorders'); v_n text;
begin
  if p_status not in ('new', 'ready', 'done', 'cancelled') then raise exception 'الحالة غير صالحة'; end if;
  if p_status = 'cancelled' and r not in ('owner', 'manager') then raise exception 'إلغاء الطلب للمالك أو المدير فقط'; end if;
  update public.pc_preorders set status = p_status where id = p_id and cafe_id = p_cafe returning customer_name into v_n;
  if v_n is null then raise exception 'الطلب غير موجود'; end if;
  perform private.audit(p_cafe, 'حالة طلب مسبق', v_n, p_status);
end;
$$;

-- ---------- 4ج) الموردون والمشتريات ----------
create table if not exists public.pc_suppliers (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id),
  name text not null check (char_length(name) between 2 and 80),
  phone text not null default '' check (char_length(phone) <= 30),
  note text not null default '' check (char_length(note) <= 200),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists pc_suppliers_cafe on public.pc_suppliers(cafe_id);
create table if not exists public.pc_supplier_moves (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id),
  supplier_id bigint not null references public.pc_suppliers(id),
  kind text not null check (kind in ('purchase', 'payment')),
  amount bigint not null check (amount between 1 and 1000000000000),
  note text not null default '' check (char_length(note) <= 200),
  invoice_no text not null default '' check (char_length(invoice_no) <= 40),
  expense_id bigint,
  at timestamptz not null default now(),
  by_name text not null default '',
  client_ref uuid,
  voided_at timestamptz, void_reason text,
  unique (cafe_id, client_ref)
);
create index if not exists pc_supplier_moves_s on public.pc_supplier_moves(supplier_id, at desc);
alter table public.pc_suppliers enable row level security;
alter table public.pc_supplier_moves enable row level security;

create or replace function public.suppliers_list(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.cafe_role := private.pc_assert(p_cafe, 'suppliers', true);
begin
  return jsonb_build_object('role', r, 'shift_open', exists (select 1 from public.shifts where cafe_id = p_cafe and closed_at is null),
    'suppliers', coalesce((select jsonb_agg(x order by x.balance desc, x.name) from (
      select s.id, s.name, s.phone, s.note, s.active,
        coalesce(sum(case when m.kind = 'purchase' then m.amount else -m.amount end) filter (where m.voided_at is null), 0)::bigint as balance,
        coalesce(sum(m.amount) filter (where m.kind = 'purchase' and m.voided_at is null and m.at > now() - interval '30 days'), 0)::bigint as bought_30,
        max(m.at) filter (where m.voided_at is null) as last_at
      from public.pc_suppliers s left join public.pc_supplier_moves m on m.supplier_id = s.id
      where s.cafe_id = p_cafe group by s.id) x), '[]'::jsonb));
end;
$$;

create or replace function public.supplier_moves(p_cafe uuid, p_supplier bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.pc_assert(p_cafe, 'suppliers', true);
  return coalesce((select jsonb_agg(to_jsonb(m) - 'cafe_id' - 'client_ref' order by m.at desc)
    from public.pc_supplier_moves m where m.cafe_id = p_cafe and m.supplier_id = p_supplier), '[]'::jsonb);
end;
$$;

create or replace function public.supplier_save(p_cafe uuid, p_id bigint, p_s jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.pc_assert(p_cafe, 'suppliers', true);
  if p_id is null then
    insert into public.pc_suppliers (cafe_id, name, phone, note)
    values (p_cafe, btrim(p_s ->> 'name'), btrim(coalesce(p_s ->> 'phone', '')), btrim(coalesce(p_s ->> 'note', ''))) returning id into v_id;
  else
    update public.pc_suppliers set name = btrim(p_s ->> 'name'), phone = btrim(coalesce(p_s ->> 'phone', '')),
      note = btrim(coalesce(p_s ->> 'note', '')), active = coalesce((p_s ->> 'active')::boolean, active)
    where id = p_id and cafe_id = p_cafe returning id into v_id;
    if v_id is null then raise exception 'المورد غير موجود'; end if;
  end if;
  perform private.audit(p_cafe, case when p_id is null then 'إضافة مورد' else 'تعديل مورد' end, btrim(p_s ->> 'name'), '');
  return jsonb_build_object('id', v_id);
end;
$$;

-- الدفعة للمورد تُسجَّل مصروفاً «مشتريات» في الصندوق (من الدرج أو من خارجه)
create or replace function public.supplier_move(p_ref uuid, p_cafe uuid, p_supplier bigint, p_kind text, p_amount bigint, p_note text, p_invoice text, p_from_drawer boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_s public.pc_suppliers; v_id bigint; v_exp bigint;
begin
  perform private.pc_assert(p_cafe, 'suppliers', true);
  select id into v_id from public.pc_supplier_moves where cafe_id = p_cafe and client_ref = p_ref;
  if v_id is not null then return jsonb_build_object('id', v_id); end if;
  select * into v_s from public.pc_suppliers where id = p_supplier and cafe_id = p_cafe;
  if v_s.id is null then raise exception 'المورد غير موجود'; end if;
  if p_kind not in ('purchase', 'payment') then raise exception 'نوع الحركة غير صالح'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'اكتب المبلغ'; end if;
  if p_kind = 'payment' then
    v_exp := (public.expense_add(p_cafe, p_amount, 'مشتريات', left('دفعة للمورد ' || v_s.name || coalesce(nullif(' · ' || btrim(coalesce(p_note, '')), ' · '), ''), 200), coalesce(p_from_drawer, false)) ->> 'id')::bigint;
  end if;
  insert into public.pc_supplier_moves (cafe_id, supplier_id, kind, amount, note, invoice_no, expense_id, by_name, client_ref)
  values (p_cafe, p_supplier, p_kind, p_amount, btrim(coalesce(p_note, '')), btrim(coalesce(p_invoice, '')), v_exp, coalesce(private.my_name(p_cafe), ''), p_ref)
  returning id into v_id;
  perform private.audit(p_cafe, case when p_kind = 'purchase' then 'فاتورة شراء' else 'دفعة لمورد' end, v_s.name, p_amount::text);
  return jsonb_build_object('id', v_id);
end;
$$;

create or replace function public.supplier_void(p_cafe uuid, p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_m public.pc_supplier_moves;
begin
  perform private.pc_assert(p_cafe, 'suppliers', true);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'اكتب سبب الإلغاء'; end if;
  update public.pc_supplier_moves set voided_at = now(), void_reason = btrim(p_reason)
  where id = p_id and cafe_id = p_cafe and voided_at is null returning * into v_m;
  if v_m.id is null then raise exception 'الحركة غير موجودة أو ملغاة'; end if;
  if v_m.expense_id is not null then perform private.expense_delete_core(p_cafe, v_m.expense_id); end if;
  perform private.audit(p_cafe, 'إلغاء حركة مورد', (select name from public.pc_suppliers where id = v_m.supplier_id), btrim(p_reason));
end;
$$;

-- ---------- 4د) الطلاب والأقساط ----------
create table if not exists public.pc_students (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id),
  name text not null check (char_length(name) between 2 and 80),
  guardian text not null default '' check (char_length(guardian) <= 80),
  phone text not null default '' check (char_length(phone) <= 30),
  class_name text not null default '' check (char_length(class_name) <= 40),
  fee_total bigint not null default 0 check (fee_total >= 0),
  year_label text not null default '' check (char_length(year_label) <= 20),
  note text not null default '' check (char_length(note) <= 200),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists pc_students_cafe on public.pc_students(cafe_id);
create table if not exists public.pc_fee_payments (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id),
  student_id bigint not null references public.pc_students(id),
  receipt_no integer not null,
  amount bigint not null check (amount between 1 and 1000000000000),
  note text not null default '' check (char_length(note) <= 200),
  at timestamptz not null default now(),
  by_name text not null default '',
  client_ref uuid,
  voided_at timestamptz, void_reason text,
  unique (cafe_id, client_ref),
  unique (cafe_id, receipt_no)
);
create index if not exists pc_fee_payments_s on public.pc_fee_payments(student_id, at desc);
alter table public.pc_students enable row level security;
alter table public.pc_fee_payments enable row level security;

create or replace function public.school_list(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.cafe_role := private.pc_assert(p_cafe, 'school');
begin
  return jsonb_build_object('role', r, 'students', coalesce((select jsonb_agg(x order by x.class_name, x.name) from (
      select s.id, s.name, s.guardian, s.phone, s.class_name, s.fee_total, s.year_label, s.note, s.active,
        coalesce(sum(p.amount) filter (where p.voided_at is null), 0)::bigint as paid,
        max(p.at) filter (where p.voided_at is null) as last_at
      from public.pc_students s left join public.pc_fee_payments p on p.student_id = s.id
      where s.cafe_id = p_cafe group by s.id) x), '[]'::jsonb),
    'month_total', coalesce((select sum(amount) from public.pc_fee_payments where cafe_id = p_cafe and voided_at is null
      and date_trunc('month', at at time zone 'Asia/Damascus') = date_trunc('month', now() at time zone 'Asia/Damascus')), 0));
end;
$$;

create or replace function public.school_payments(p_cafe uuid, p_student bigint)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.pc_assert(p_cafe, 'school');
  return coalesce((select jsonb_agg(to_jsonb(p) - 'cafe_id' - 'client_ref' order by p.at desc)
    from public.pc_fee_payments p where p.cafe_id = p_cafe and p.student_id = p_student), '[]'::jsonb);
end;
$$;

create or replace function public.school_save_student(p_cafe uuid, p_id bigint, p_s jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  perform private.pc_assert(p_cafe, 'school', true);
  if p_id is null then
    insert into public.pc_students (cafe_id, name, guardian, phone, class_name, fee_total, year_label, note)
    values (p_cafe, btrim(p_s ->> 'name'), btrim(coalesce(p_s ->> 'guardian', '')), btrim(coalesce(p_s ->> 'phone', '')),
      btrim(coalesce(p_s ->> 'class_name', '')), coalesce((p_s ->> 'fee_total')::bigint, 0), btrim(coalesce(p_s ->> 'year_label', '')),
      btrim(coalesce(p_s ->> 'note', ''))) returning id into v_id;
  else
    update public.pc_students set name = btrim(p_s ->> 'name'), guardian = btrim(coalesce(p_s ->> 'guardian', '')), phone = btrim(coalesce(p_s ->> 'phone', '')),
      class_name = btrim(coalesce(p_s ->> 'class_name', '')), fee_total = coalesce((p_s ->> 'fee_total')::bigint, 0),
      year_label = btrim(coalesce(p_s ->> 'year_label', '')), note = btrim(coalesce(p_s ->> 'note', '')), active = coalesce((p_s ->> 'active')::boolean, active)
    where id = p_id and cafe_id = p_cafe returning id into v_id;
    if v_id is null then raise exception 'الطالب غير موجود'; end if;
  end if;
  perform private.audit(p_cafe, case when p_id is null then 'إضافة طالب' else 'تعديل طالب' end, btrim(p_s ->> 'name'), '');
  return jsonb_build_object('id', v_id);
end;
$$;

-- دفعة قسط: رقم إيصال متسلسل لكل مدرسة
create or replace function public.school_pay(p_ref uuid, p_cafe uuid, p_student bigint, p_amount bigint, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_s public.pc_students; v_paid bigint; v_no integer; v_id bigint;
begin
  perform private.pc_assert(p_cafe, 'school');
  select id, receipt_no into v_id, v_no from public.pc_fee_payments where cafe_id = p_cafe and client_ref = p_ref;
  if v_id is not null then return jsonb_build_object('id', v_id, 'receipt_no', v_no); end if;
  select * into v_s from public.pc_students where id = p_student and cafe_id = p_cafe;
  if v_s.id is null then raise exception 'الطالب غير موجود'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'اكتب المبلغ'; end if;
  select coalesce(sum(amount), 0) into v_paid from public.pc_fee_payments where student_id = p_student and voided_at is null;
  if v_s.fee_total > 0 and v_paid + p_amount > v_s.fee_total then raise exception 'المبلغ أكبر من المتبقي على الطالب (%)', v_s.fee_total - v_paid; end if;
  perform pg_advisory_xact_lock(hashtext('pc_receipt' || p_cafe::text));
  select coalesce(max(receipt_no), 0) + 1 into v_no from public.pc_fee_payments where cafe_id = p_cafe;
  insert into public.pc_fee_payments (cafe_id, student_id, receipt_no, amount, note, by_name, client_ref)
  values (p_cafe, p_student, v_no, p_amount, btrim(coalesce(p_note, '')), coalesce(private.my_name(p_cafe), ''), p_ref) returning id into v_id;
  perform private.audit(p_cafe, 'قبض قسط', v_s.name, p_amount::text);
  return jsonb_build_object('id', v_id, 'receipt_no', v_no);
end;
$$;

create or replace function public.school_void(p_cafe uuid, p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_n text;
begin
  perform private.pc_assert(p_cafe, 'school', true);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'اكتب سبب الإلغاء'; end if;
  update public.pc_fee_payments set voided_at = now(), void_reason = btrim(p_reason)
  where id = p_id and cafe_id = p_cafe and voided_at is null returning (select name from public.pc_students where id = student_id) into v_n;
  if v_n is null then raise exception 'الدفعة غير موجودة أو ملغاة'; end if;
  perform private.audit(p_cafe, 'إلغاء إيصال قسط', v_n, btrim(p_reason));
end;
$$;

-- ---------- الصلاحيات: لا وصول مباشر للجداول، فقط عبر الدوال ----------
revoke all on public.pc_customers, public.pc_ledger, public.pc_preorders, public.pc_suppliers,
  public.pc_supplier_moves, public.pc_students, public.pc_fee_payments from anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'credit_list(uuid)', 'credit_moves(uuid,bigint)', 'credit_save_customer(uuid,bigint,jsonb)', 'credit_move(uuid,uuid,bigint,text,bigint,text)', 'credit_void(uuid,bigint,text)',
    'preorders_list(uuid,date,date)', 'preorder_save(uuid,bigint,jsonb)', 'preorder_status(uuid,bigint,text)',
    'suppliers_list(uuid)', 'supplier_moves(uuid,bigint)', 'supplier_save(uuid,bigint,jsonb)', 'supplier_move(uuid,uuid,bigint,text,bigint,text,text,boolean)', 'supplier_void(uuid,bigint,text)',
    'school_list(uuid)', 'school_payments(uuid,bigint)', 'school_save_student(uuid,bigint,jsonb)', 'school_pay(uuid,uuid,bigint,bigint,text)', 'school_void(uuid,bigint,text)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
