-- =========================================================
-- PrimeView — 0004: أساس المنصة (المرحلة ١)
-- كل مقهى مشترك = صف في cafes، وأعضاؤه في cafe_members، واشتراكه (الوحدات + تاريخ الانتهاء)
-- في subscriptions. الوحدات هي نفسها وحدات «صمّم باقتك» (pv_content.data.builder.modules).
-- الحساب الجديد يُنشأ فقط بكود تفعيل يصدره مدير PrimeView بعد الدفع (التسجيل المفتوح يبقى مقفولاً).
-- لا صلاحيات مباشرة على الجداول: كل شيء يمر عبر دوال تتحقق من الصلاحية.
-- فترة السماح بعد انتهاء الاشتراك: 7 أيام، بعدها تُقفل الأدوات وتبقى البيانات.
-- غير مدمّر: جداول ودوال جديدة فقط.
-- =========================================================

do $$ begin
  create type public.cafe_role as enum ('owner', 'manager', 'cashier', 'kitchen');
exception when duplicate_object then null; end $$;

create table if not exists public.cafes (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,39}$'),
  name         text not null check (char_length(name) between 2 and 80),
  logo_url     text not null default '' check (char_length(logo_url) <= 500),
  brand_color  text not null default '#0e9f6e' check (brand_color ~ '^#[0-9a-fA-F]{6}$'),
  created_at   timestamptz not null default now()
);

create table if not exists public.cafe_members (
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.cafe_role not null default 'owner',
  created_at  timestamptz not null default now(),
  primary key (cafe_id, user_id)
);
create index if not exists cafe_members_user_idx on public.cafe_members (user_id);

create table if not exists public.subscriptions (
  cafe_id     uuid primary key references public.cafes (id) on delete cascade,
  modules     jsonb not null check (jsonb_typeof(modules) = 'object'),
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz not null,
  order_id    bigint references public.pv_orders (id) on delete set null,
  updated_at  timestamptz not null default now()
);

create table if not exists public.activation_codes (
  id          bigint generated always as identity primary key,
  code_hash   text not null unique,
  order_id    bigint references public.pv_orders (id) on delete set null,
  modules     jsonb not null check (jsonb_typeof(modules) = 'object'),
  months      integer not null check (months between 1 and 36),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 days',
  used_at     timestamptz,
  cafe_id     uuid references public.cafes (id) on delete set null
);
create index if not exists activation_codes_order_idx on public.activation_codes (order_id);

alter table public.cafes            enable row level security;
alter table public.cafe_members     enable row level security;
alter table public.subscriptions    enable row level security;
alter table public.activation_codes enable row level security;
revoke all on public.cafes, public.cafe_members, public.subscriptions, public.activation_codes from anon, authenticated;

-- ---------------------------------------------------------
-- مساعدات داخلية
-- ---------------------------------------------------------
create or replace function private.grace_days() returns integer
language sql immutable set search_path = '' as $$ select 7 $$;

-- حالة الاشتراك: active (فعّال) · grace (انتهى وضمن فترة السماح) · expired (مقفول) · none
create or replace function private.sub_state(p_ends timestamptz) returns text
language sql stable set search_path = '' as $$
  select case
    when p_ends is null then 'none'
    when p_ends > now() then 'active'
    when p_ends + make_interval(days => private.grace_days()) > now() then 'grace'
    else 'expired' end;
$$;

create or replace function private.member_role(p_cafe uuid) returns public.cafe_role
language sql stable security definer set search_path = '' as $$
  select role from public.cafe_members where cafe_id = p_cafe and user_id = auth.uid();
$$;

-- هل المستخدم الحالي عضو بالمقهى، والوحدة ضمن اشتراكه، والاشتراك فعّال أو بفترة السماح؟
-- (ستستعملها سياسات RLS لجداول الأدوات بالمراحل الجاية)
create or replace function private.has_module(p_cafe uuid, p_module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cafe_members m join public.subscriptions s on s.cafe_id = m.cafe_id
    where m.cafe_id = p_cafe and m.user_id = auth.uid()
      and s.modules ? p_module and private.sub_state(s.ends_at) in ('active', 'grace'));
$$;

-- الكود يُخزَّن مشفّراً (sha256) بعد توحيد كتابته: أحرف كبيرة بدون شرطات أو مسافات
create or replace function private.code_hash(p_code text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(regexp_replace(upper(coalesce(p_code, '')), '[^0-9A-F]', '', 'g'), 'UTF8')), 'hex');
$$;

-- يتحقق أن الوحدات موجودة في «صمّم باقتك» وأن أعدادها ضمن الحد
create or replace function private.check_modules(p jsonb) returns void
language plpgsql stable set search_path = '' as $$
declare v_mods jsonb; k text; m jsonb; q numeric;
begin
  if jsonb_typeof(p) is distinct from 'object' or p = '{}'::jsonb then raise exception 'الوحدات غير صالحة'; end if;
  select data -> 'builder' -> 'modules' into v_mods from public.pv_content where id = 1;
  if v_mods is null then raise exception 'الحاسبة غير مفعّلة حالياً'; end if;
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

-- قلب التفعيل: ينشئ المقهى ويربط المالك ويفتح الاشتراك، ويحرق الكود (مرة واحدة فقط)
create or replace function private.claim_activation_core(p_code text, p_user uuid, p_cafe_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ac public.activation_codes; v_cafe uuid; v_slug text;
begin
  p_cafe_name := btrim(coalesce(p_cafe_name, ''));
  if p_user is null then raise exception 'يجب تسجيل الدخول'; end if;
  if char_length(p_cafe_name) not between 2 and 80 then raise exception 'اسم المقهى غير صالح'; end if;
  select * into v_ac from public.activation_codes where code_hash = private.code_hash(p_code) for update;
  if v_ac.id is null or v_ac.used_at is not null or v_ac.expires_at <= now() then
    raise exception 'كود التفعيل غير صالح أو مستعمل';
  end if;
  if exists (select 1 from public.cafe_members where user_id = p_user and role = 'owner') then
    raise exception 'هذا الحساب مربوط بمقهى مفعّل. تواصل معنا لإضافة مقهى ثاني';
  end if;
  loop
    v_slug := 'cafe-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 6);
    exit when not exists (select 1 from public.cafes where slug = v_slug);
  end loop;
  insert into public.cafes (slug, name) values (v_slug, p_cafe_name) returning id into v_cafe;
  insert into public.cafe_members (cafe_id, user_id, role) values (v_cafe, p_user, 'owner');
  insert into public.subscriptions (cafe_id, modules, starts_at, ends_at, order_id)
  values (v_cafe, v_ac.modules, now(), now() + make_interval(months => v_ac.months), v_ac.order_id);
  update public.activation_codes set used_at = now(), cafe_id = v_cafe where id = v_ac.id;
  return jsonb_build_object('cafe_id', v_cafe);
end;
$$;

revoke all on function private.grace_days(), private.sub_state(timestamptz), private.member_role(uuid),
  private.has_module(uuid, text), private.code_hash(text), private.check_modules(jsonb),
  private.claim_activation_core(text, uuid, text) from public;
grant execute on function private.grace_days(), private.sub_state(timestamptz), private.member_role(uuid),
  private.has_module(uuid, text) to authenticated;

-- ---------------------------------------------------------
-- للمشترك (مسجّل دخول)
-- ---------------------------------------------------------
-- مقاهيّ: الاسم والهوية ودوري والوحدات المفتوحة وحالة الاشتراك
create or replace function public.my_cafes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
      'role', m.role,
      'modules', case when private.sub_state(s.ends_at) in ('active', 'grace') then s.modules else '{}'::jsonb end,
      'subscribed', coalesce(s.modules, '{}'::jsonb),
      'ends_at', s.ends_at, 'state', private.sub_state(s.ends_at), 'grace_days', private.grace_days()
    ) order by c.created_at), '[]'::jsonb)
  from public.cafe_members m
  join public.cafes c on c.id = m.cafe_id
  left join public.subscriptions s on s.cafe_id = c.id
  where m.user_id = auth.uid();
$$;

-- تعديل اسم المقهى ولونه (المالك أو المدير)
create or replace function public.update_my_cafe(p_cafe uuid, p_name text, p_color text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if private.member_role(p_cafe) is null or private.member_role(p_cafe) not in ('owner', 'manager') then
    raise exception 'هذه العملية للمالك أو المدير فقط';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'اسم المقهى غير صالح'; end if;
  if coalesce(p_color, '') !~ '^#[0-9a-fA-F]{6}$' then raise exception 'اللون غير صالح'; end if;
  update public.cafes set name = btrim(p_name), brand_color = p_color where id = p_cafe;
end;
$$;

-- تفعيل كود لحساب موجود (مسجّل دخول)
create or replace function public.claim_activation(p_code text, p_cafe_name text) returns jsonb
language sql security definer set search_path = '' as $$
  select private.claim_activation_core(p_code, auth.uid(), p_cafe_name);
$$;

-- ---------------------------------------------------------
-- لدالة السيرفر claim-activation فقط (service_role): حساب جديد + تفعيل
-- ---------------------------------------------------------
create or replace function public.activation_code_ok(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.activation_codes
                 where code_hash = private.code_hash(p_code) and used_at is null and expires_at > now());
$$;

create or replace function public.claim_activation_service(p_code text, p_user uuid, p_cafe_name text) returns jsonb
language sql security definer set search_path = '' as $$
  select private.claim_activation_core(p_code, p_user, p_cafe_name);
$$;

-- ---------------------------------------------------------
-- لمدير PrimeView (صفحة الإعدادات)
-- ---------------------------------------------------------
-- بعد الدفع: يصدر كود تفعيل لطلب من الحاسبة (يُعرض مرة واحدة، والقاعدة تحفظ نسخته المشفّرة فقط)
create or replace function public.pv_activate_order(p_order bigint, p_months integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sel jsonb; v_code text;
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'المدة غير صالحة'; end if;
  select selection into v_sel from public.pv_orders where id = p_order;
  if v_sel is null then raise exception 'الطلب غير موجود'; end if;
  perform private.check_modules(v_sel);
  -- أي كود سابق غير مستعمل لنفس الطلب يبطل
  update public.activation_codes set expires_at = now() where order_id = p_order and used_at is null and expires_at > now();
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.activation_codes (code_hash, order_id, modules, months) values (private.code_hash(v_code), p_order, v_sel, p_months);
  update public.pv_orders set status = 'won' where id = p_order;
  return jsonb_build_object('code', substr(v_code, 1, 4) || '-' || substr(v_code, 5, 4) || '-' || substr(v_code, 9, 4),
                            'expires_at', now() + interval '30 days');
end;
$$;

create or replace function public.pv_list_cafes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'created_at', c.created_at,
      'owner', (select u.email from public.cafe_members m join auth.users u on u.id = m.user_id
                where m.cafe_id = c.id and m.role = 'owner' limit 1),
      'modules', coalesce(s.modules, '{}'::jsonb), 'ends_at', s.ends_at, 'state', private.sub_state(s.ends_at),
      'order_ref', (select o.ref from public.pv_orders o where o.id = s.order_id)
    ) order by s.ends_at nulls first), '[]'::jsonb)
    from public.cafes c left join public.subscriptions s on s.cafe_id = c.id);
end;
$$;

-- تجديد: يضيف أشهر من تاريخ الانتهاء، أو من اليوم إذا كان منتهياً
create or replace function public.pv_renew_cafe(p_cafe uuid, p_months integer) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_end timestamptz;
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  if p_months is null or p_months not between 1 and 36 then raise exception 'المدة غير صالحة'; end if;
  update public.subscriptions set ends_at = greatest(ends_at, now()) + make_interval(months => p_months), updated_at = now()
   where cafe_id = p_cafe returning ends_at into v_end;
  if v_end is null then raise exception 'المقهى غير موجود'; end if;
  return v_end;
end;
$$;

-- ترقية أو تخفيض: يغيّر وحدات الاشتراك
create or replace function public.pv_set_cafe_modules(p_cafe uuid, p_modules jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  perform private.check_modules(p_modules);
  update public.subscriptions set modules = p_modules, updated_at = now() where cafe_id = p_cafe;
  if not found then raise exception 'المقهى غير موجود'; end if;
end;
$$;

-- الصلاحيات: كل دالة لمين بالضبط
revoke all on function public.my_cafes(), public.update_my_cafe(uuid, text, text), public.claim_activation(text, text),
  public.activation_code_ok(text), public.claim_activation_service(text, uuid, text),
  public.pv_activate_order(bigint, integer), public.pv_list_cafes(), public.pv_renew_cafe(uuid, integer),
  public.pv_set_cafe_modules(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.my_cafes(), public.update_my_cafe(uuid, text, text), public.claim_activation(text, text),
  public.pv_activate_order(bigint, integer), public.pv_list_cafes(), public.pv_renew_cafe(uuid, integer),
  public.pv_set_cafe_modules(uuid, jsonb) to authenticated;
grant execute on function public.activation_code_ok(text), public.claim_activation_service(text, uuid, text) to service_role;
