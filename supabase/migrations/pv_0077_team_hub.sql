-- =========================================================
-- pv_0077: تطبيق العمال الموحّد (المرحلة 1: القاعدة)
-- - شخص واحد = حساب واحد في كل مشاريع برايم فيو (team_people): اسم + جوال أو بريد + PIN.
-- - دعوة لمرة واحدة صالحة 48 ساعة (team_invites) يولّدها المالك أو المدير، فيها الدور والأدوات والدوام.
-- - صلاحيات الموظف في المشروع (team_access): الأدوات المسموحة، وجدول الدوام، وقفل خارج الدوام، وسماح مؤقت، وإيقاف.
-- - الحضور والانصراف (team_attendance) وتنبيه التأخر (team_alerts).
-- - القفل من الخادم: private.member_role و private.has_module و private.hall_kind تحترم الدوام والأدوات.
-- - إشعارات نوع 'team': اختبار، تأخر، سماح مؤقت.
-- =========================================================

-- ---------- الجداول ----------
create table if not exists public.team_people (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 2 and 40),
  phone text unique check (phone ~ '^[0-9]{8,15}$'),
  email text unique check (email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' and char_length(email) <= 254),
  pin_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (phone is not null or email is not null)
);

create table if not exists public.team_access (
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  job text check (char_length(job) <= 40),
  tools text[],                 -- null = كل أدوات الدور
  modules text[],               -- وحدات الاشتراك المسموحة (تُحسب من الأدوات عند الحفظ)
  schedule jsonb not null default '{}'::jsonb,   -- {"0":[["09:00","17:00"]], ...} المفتاح يوم الأسبوع (0 = الأحد)
  enforce_hours boolean not null default false,  -- قفل الأدوات خارج الدوام
  override_until timestamptz,   -- سماح مؤقت من المدير
  suspended_at timestamptz,     -- موقوف: لا يدخل أي أداة
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (cafe_id, user_id)
);

create table if not exists public.team_invites (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  code_hash text not null unique,
  name text not null check (char_length(name) between 2 and 40),
  role text not null check (role in ('manager', 'cashier', 'kitchen', 'waiter', 'charcoal', 'hall')),
  job text check (char_length(job) <= 40),
  tools text[],
  schedule jsonb not null default '{}'::jsonb,
  enforce_hours boolean not null default false,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '48 hours',
  used_at timestamptz, used_by uuid, revoked_at timestamptz
);
create index if not exists team_invites_cafe on public.team_invites (cafe_id) where used_at is null and revoked_at is null;

create table if not exists public.team_attendance (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  in_at timestamptz not null default now(),
  out_at timestamptz,
  shift_start timestamptz,
  late_min integer not null default 0 check (late_min >= 0)
);
create unique index if not exists team_attendance_open on public.team_attendance (cafe_id, user_id) where out_at is null;
create index if not exists team_attendance_day on public.team_attendance (cafe_id, in_at);

create table if not exists public.team_alerts (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('late')),
  shift_start timestamptz not null,
  created_at timestamptz not null default now(),
  unique (cafe_id, user_id, kind, shift_start)
);

create table if not exists public.team_attempts (
  ip text not null, ident text not null, ok boolean not null, at timestamptz not null default now()
);
create index if not exists team_attempts_ip on public.team_attempts (ip, at);
create index if not exists team_attempts_ident on public.team_attempts (ident, at);

alter table public.team_people enable row level security;
alter table public.team_access enable row level security;
alter table public.team_invites enable row level security;
alter table public.team_attendance enable row level security;
alter table public.team_alerts enable row level security;
alter table public.team_attempts enable row level security;
revoke all on public.team_people, public.team_access, public.team_invites, public.team_attendance, public.team_alerts, public.team_attempts from anon, authenticated;

-- ---------- أدوات مساعدة ----------
-- رمز الدعوة: 8 خانات من حروف وأرقام لا تتشابه (بلا O و0 و I و1 و L)
create or replace function private.team_code_hash(p_code text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to('team:' || regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 'UTF8')), 'hex');
$$;

create or replace function private.team_new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare a text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea := extensions.gen_random_bytes(8); s text := ''; i int;
begin
  for i in 0..7 loop s := s || substr(a, (get_byte(b, i) % 31) + 1, 1); end loop;
  return substr(s, 1, 4) || '-' || substr(s, 5, 4);
end $$;

-- الأدوات: وحدة الاشتراك التي تفتحها، والأدوار التي يمكن منحها لها (مطابقة لـ src/lib/tools.ts)
create or replace function private.team_tool_map() returns table (tool text, module text, roles text[])
language sql immutable set search_path = '' as $$
  values
    ('dashboard', 'accounting', array['manager']), ('orders', 'orders', array['manager', 'cashier']),
    ('kitchen', 'kitchen', array['manager', 'cashier', 'kitchen']), ('tables', 'orders', array['manager', 'cashier']),
    ('calls', 'orders', array['manager', 'cashier']), ('preorders', 'preorders', array['manager', 'cashier']),
    ('schedule', 'booking', array['manager', 'cashier']), ('approvals', null, array['manager', 'cashier']),
    ('loyalty', 'loyalty', array['manager', 'cashier']), ('promo', 'menu', array['manager', 'cashier']),
    ('credit', 'credit', array['manager', 'cashier']), ('catalog', 'menu', array['manager', 'cashier']),
    ('recipes', 'inventory', array['manager']), ('inventory', 'inventory', array['manager', 'cashier']),
    ('suppliers', 'suppliers', array['manager']), ('cash', 'accounting', array['manager', 'cashier']),
    ('reports', 'accounting', array['manager']), ('items', 'accounting', array['manager']),
    ('payroll', 'accounting', array['manager', 'cashier']), ('school', 'school', array['manager', 'cashier']),
    ('audit', null, array['manager']), ('settings', null, array['manager', 'cashier']),
    ('printer', 'orders', array['manager', 'cashier']), ('printlog', 'orders', array['manager', 'cashier']),
    ('wifi', 'orders', array['manager', 'cashier']), ('nfc', 'nfc', array['manager']),
    ('help', null, array['manager', 'cashier']), ('support', null, array['manager']), ('team', null, array['manager'])
$$;

-- الوحدات المسموحة لقائمة أدوات: وحدات الأدوات + ما تحتاجه (requires) من قائمة أسعار برايم كاش
create or replace function private.team_modules(p_tools text[]) returns text[]
language sql stable security definer set search_path = '' as $$
  with recursive req as (
    select a ->> 'id' id, coalesce(array(select jsonb_array_elements_text(a -> 'requires')), '{}') r
      from public.pv_content c, jsonb_array_elements(c.data -> 'primecash' -> 'addons') a where c.id = 1
  ), m(id) as (
    select distinct t.module from private.team_tool_map() t where t.tool = any (p_tools) and t.module is not null
    union
    select x from m join req on req.id = m.id, unnest(req.r) x
  )
  select coalesce(array_agg(distinct id), '{}') from m;
$$;

-- الوحدات التي تقفلها الأدوات (وحدة لا تخص أي أداة تبقى مفتوحة، مثل المساعد الذكي)
create or replace function private.team_tool_modules() returns text[]
language sql stable security definer set search_path = '' as $$
  select array_agg(distinct module) from private.team_tool_map() where module is not null;
$$;

-- جدول الدوام صالح؟ مفاتيح 0..6، ولكل يوم حتى دوامين [بداية, نهاية] بصيغة HH:MM (النهاية قبل البداية = بعد منتصف الليل)
create or replace function private.team_schedule_ok(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(coalesce(p, '{}')) = 'object'
     and not exists (
       select 1 from jsonb_each(coalesce(p, '{}')) d
        where d.key !~ '^[0-6]$' or jsonb_typeof(d.value) <> 'array' or jsonb_array_length(d.value) > 2
           or exists (select 1 from jsonb_array_elements(d.value) x
                       where jsonb_typeof(x) <> 'array' or jsonb_array_length(x) <> 2
                          or coalesce(x ->> 0, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                          or coalesce(x ->> 1, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                          or x ->> 0 = x ->> 1));
$$;

-- الدوامات حول وقت معيّن (أمس واليوم وغداً) بتوقيت دمشق
create or replace function private.team_shifts(p_schedule jsonb, p_at timestamptz)
returns table (s timestamptz, e timestamptz)
language sql stable set search_path = '' as $$
  select st, case when en <= st then en + interval '1 day' else en end
    from (select ((d::date + (x ->> 0)::time) at time zone 'Asia/Damascus') st,
                 ((d::date + (x ->> 1)::time) at time zone 'Asia/Damascus') en
            from generate_series((p_at at time zone 'Asia/Damascus')::date - 1, (p_at at time zone 'Asia/Damascus')::date + 1, interval '1 day') d,
                 jsonb_array_elements(coalesce(p_schedule -> extract(dow from d)::int::text, '[]'::jsonb)) x) q;
$$;

-- هل يُسمح للموظف الآن؟ (غير موقوف، وداخل دوامه بهامش نصف ساعة، أو بدأ دوامه، أو عنده سماح مؤقت)
create or replace function private.team_on_duty(p_cafe uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when a.suspended_at is not null then false
      when not a.enforce_hours then true
      when a.override_until > now() then true
      when exists (select 1 from public.team_attendance t where t.cafe_id = a.cafe_id and t.user_id = a.user_id and t.out_at is null and t.in_at > now() - interval '16 hours') then true
      else exists (select 1 from private.team_shifts(a.schedule, now()) w where now() between w.s - interval '30 minutes' and w.e + interval '30 minutes')
    end
    from public.team_access a where a.cafe_id = p_cafe and a.user_id = p_user), true);
$$;

-- الوحدة مسموحة لهذا الموظف؟ (المالك وكل من لا قيود عليه: نعم)
create or replace function private.team_module_ok(p_cafe uuid, p_module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select a.modules is null or p_module = any (a.modules) or not (p_module = any (private.team_tool_modules()))
      from public.team_access a where a.cafe_id = p_cafe and a.user_id = auth.uid()), true);
$$;

-- ---------- القفل من الخادم ----------
-- الدور: المالك دائماً، وغيره فقط داخل دوامه وغير موقوف
create or replace function private.member_role(p_cafe uuid) returns public.cafe_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.cafe_members m
   where m.cafe_id = p_cafe and m.user_id = auth.uid()
     and (m.role = 'owner' or private.team_on_duty(p_cafe, m.user_id));
$$;

create or replace function private.has_module(p_cafe uuid, p_module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cafe_members m join public.subscriptions s on s.cafe_id = m.cafe_id
     where m.cafe_id = p_cafe and m.user_id = auth.uid() and s.modules ? p_module
       and private.sub_state(s.ends_at, s.trial) in ('active', 'grace')
       and (m.role = 'owner' or private.team_on_duty(p_cafe, m.user_id)))
   and private.team_module_ok(p_cafe, p_module);
$$;

create or replace function private.hall_kind(p_cafe uuid) returns text
language sql stable security definer set search_path = '' as $$
  select h.kind from public.hall_staff h
    left join public.employees e on e.id = h.employee_id
   where h.user_id = auth.uid() and h.cafe_id = p_cafe and h.active
     and (h.employee_id is null or (e.active and e.deleted_at is null))
     and private.team_on_duty(p_cafe, h.user_id);
$$;

-- حالة الدوام للعرض في التطبيق
create or replace function private.team_duty(p_cafe uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'on', private.team_on_duty(p_cafe, p_user),
    'enforce', coalesce(a.enforce_hours, false),
    'suspended', a.suspended_at is not null,
    'override_until', case when a.override_until > now() then a.override_until end,
    'schedule', coalesce(a.schedule, '{}'::jsonb),
    'clocked_in', (select t.in_at from public.team_attendance t where t.cafe_id = p_cafe and t.user_id = p_user and t.out_at is null),
    'shift', (select jsonb_build_object('s', w.s, 'e', w.e) from private.team_shifts(coalesce(a.schedule, '{}'::jsonb), now()) w where w.e > now() order by w.s limit 1))
  from (select 1) one left join public.team_access a on a.cafe_id = p_cafe and a.user_id = p_user;
$$;

-- قائمة أنشطتي: نضيف الأدوات المسموحة والعمل وحالة الدوام
create or replace function public.my_cafes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color, 'parent_id', c.parent_id, 'branch_label', c.branch_label,
      'kind', c.kind,
      'role', m.role, 'member_name', m.name,
      'modules', case when private.sub_state(s.ends_at, s.trial) in ('active', 'grace') then s.modules else '{}'::jsonb end,
      'subscribed', coalesce(s.modules, '{}'::jsonb),
      'ends_at', case when s.paused_left is null then s.ends_at end, 'state', private.sub_state(s.ends_at, s.trial), 'grace_days', private.grace_days(),
      'trial', coalesce(s.trial, false), 'suspended', s.paused_left is not null,
      'tools', case when m.role <> 'owner' then to_jsonb(a.tools) end,
      'job', a.job,
      'duty', case when m.role <> 'owner' then private.team_duty(c.id, m.user_id) end
    ) order by c.created_at), '[]'::jsonb)
  from public.cafe_members m
  join public.cafes c on c.id = m.cafe_id
  left join public.subscriptions s on s.cafe_id = c.id
  left join public.team_access a on a.cafe_id = m.cafe_id and a.user_id = m.user_id
  where m.user_id = auth.uid();
$$;

create or replace function public.hall_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
    'member_name', h.name, 'kind', h.kind, 'role', 'hall', 'duty', private.team_duty(c.id, h.user_id))
  from public.hall_staff h join public.cafes c on c.id = h.cafe_id left join public.employees e on e.id = h.employee_id
  where h.user_id = auth.uid() and h.active and (h.employee_id is null or (e.active and e.deleted_at is null));
$$;

-- ---------- إدارة الفريق (المالك، والمدير لغير المديرين) ----------
-- اسم الموظف للسجل والإشعارات
create or replace function private.team_name(p_cafe uuid, p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select name from public.team_people where user_id = p_user),
                  (select name from public.cafe_members where cafe_id = p_cafe and user_id = p_user),
                  (select name from public.hall_staff where cafe_id = p_cafe and user_id = p_user), 'موظف');
$$;

create or replace function private.team_admin(p_cafe uuid) returns public.cafe_role
language plpgsql stable security definer set search_path = '' as $$
declare v public.cafe_role := private.member_role(p_cafe);
begin
  if v is null or v not in ('owner', 'manager') then raise exception 'إدارة الفريق للمالك والمدير فقط'; end if;
  return v;
end $$;

-- الأدوات بعد قصّها على ما يسمح به الدور
create or replace function private.team_clean_tools(p_role text, p_tools text[]) returns text[]
language sql stable set search_path = '' as $$
  select case when p_tools is null or p_role not in ('manager', 'cashier', 'kitchen') then null
    else coalesce((select array_agg(distinct t.tool) from private.team_tool_map() t where t.tool = any (p_tools) and p_role = any (t.roles)), '{}') end;
$$;

create or replace function public.team_invite_create(p_cafe uuid, p_name text, p_role text, p_job text, p_tools text[], p_schedule jsonb, p_enforce boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe); v_code text; v_inv public.team_invites;
begin
  if char_length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسم الموظف'; end if;
  if p_role not in ('manager', 'cashier', 'kitchen', 'waiter', 'charcoal', 'hall') then raise exception 'اختر الدور'; end if;
  if p_role = 'manager' and v_me <> 'owner' then raise exception 'إضافة مدير للمالك فقط'; end if;
  if not private.team_schedule_ok(p_schedule) then raise exception 'جدول الدوام غير صالح'; end if;
  if coalesce(p_enforce, false) and coalesce(p_schedule, '{}'::jsonb) = '{}'::jsonb then raise exception 'حدد أيام الدوام وأوقاته قبل تفعيل القفل خارج الدوام'; end if;
  if (select count(*) from public.team_invites where cafe_id = p_cafe and used_at is null and revoked_at is null and expires_at > now()) >= 20 then
    raise exception 'لديك 20 دعوة لم تُستعمل بعد. ألغِ بعضها أولاً';
  end if;
  v_code := private.team_new_code();
  insert into public.team_invites (cafe_id, code_hash, name, role, job, tools, schedule, enforce_hours, created_by)
  values (p_cafe, private.team_code_hash(v_code), btrim(p_name), p_role, nullif(btrim(coalesce(p_job, '')), ''),
          private.team_clean_tools(p_role, p_tools), coalesce(p_schedule, '{}'::jsonb), coalesce(p_enforce, false), auth.uid())
  returning * into v_inv;
  return jsonb_build_object('id', v_inv.id, 'code', v_code, 'expires_at', v_inv.expires_at);
end $$;

create or replace function public.team_invite_revoke(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.team_admin(p_cafe);
  update public.team_invites set revoked_at = now() where id = p_id and cafe_id = p_cafe and used_at is null and revoked_at is null;
end $$;

-- معاينة الدعوة قبل التسجيل (للزائر): اسم النشاط وشعاره والدور فقط
create or replace function public.team_invite_peek(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('business', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color, 'name', i.name, 'role', i.role, 'job', i.job)
    from public.team_invites i join public.cafes c on c.id = i.cafe_id
   where i.code_hash = private.team_code_hash(p_code) and i.used_at is null and i.revoked_at is null and i.expires_at > now();
$$;

-- ربط الدعوة بالحساب (من الدالة الطرفية team فقط)
create or replace function private.team_join_core(p_code text, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.team_invites; v_emp bigint; v_name text; v_phone text;
begin
  select * into v from public.team_invites where code_hash = private.team_code_hash(p_code) for update;
  if v.id is null or v.used_at is not null or v.revoked_at is not null or v.expires_at <= now() then
    raise exception 'رمز الدعوة غير صالح أو مستخدم أو انتهت مدته. اطلب رمزاً جديداً';
  end if;
  select name, phone into v_name, v_phone from public.team_people where user_id = p_user;
  v_name := coalesce(v_name, v.name);
  if exists (select 1 from public.cafe_members where cafe_id = v.cafe_id and user_id = p_user)
     or exists (select 1 from public.hall_staff where cafe_id = v.cafe_id and user_id = p_user and active) then
    raise exception 'أنت مسجّل في هذا المشروع من قبل';
  end if;
  if v.role in ('waiter', 'charcoal', 'hall') and exists (select 1 from public.hall_staff where user_id = p_user) then
    raise exception 'حسابك مسجّل كعامل صالة في مشروع آخر. استعمل رقماً أو بريداً آخر لهذا المشروع';
  end if;
  if (select count(*) from public.cafe_members where cafe_id = v.cafe_id) + (select count(*) from public.hall_staff where cafe_id = v.cafe_id and active) >= 60 then
    raise exception 'بلغ المشروع الحد الأعلى للموظفين';
  end if;
  insert into public.employees (cafe_id, name, job, phone, member_user_id)
  values (v.cafe_id, left(v_name, 60), left(coalesce(v.job, case v.role when 'manager' then 'مدير' when 'cashier' then 'كاشير' when 'kitchen' then 'مطبخ' when 'waiter' then 'كرسون' when 'charcoal' then 'أراكيل' else 'عامل صالة' end), 40), v_phone, p_user)
  returning id into v_emp;
  if v.role in ('manager', 'cashier', 'kitchen') then
    insert into public.cafe_members (cafe_id, user_id, role, name) values (v.cafe_id, p_user, v.role::public.cafe_role, left(v_name, 40));
  else
    insert into public.hall_staff (user_id, cafe_id, employee_id, name, kind) values (p_user, v.cafe_id, v_emp, left(v_name, 60), v.role);
  end if;
  insert into public.team_access (cafe_id, user_id, job, tools, modules, schedule, enforce_hours)
  values (v.cafe_id, p_user, v.job, v.tools, case when v.tools is not null then private.team_modules(v.tools) end, v.schedule, v.enforce_hours)
  on conflict (cafe_id, user_id) do update set job = excluded.job, tools = excluded.tools, modules = excluded.modules,
    schedule = excluded.schedule, enforce_hours = excluded.enforce_hours, suspended_at = null, updated_at = now();
  update public.team_invites set used_at = now(), used_by = p_user where id = v.id;
  return jsonb_build_object('cafe_id', v.cafe_id, 'role', v.role);
end $$;

-- عمليات الدالة الطرفية team (مفتاح الخادم فقط)
create or replace function public.team_service(p_action text, p_args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_ident text := lower(btrim(coalesce(p_args ->> 'ident', ''))); v_ip text := left(coalesce(p_args ->> 'ip', ''), 60);
  v_pin text := coalesce(p_args ->> 'pin', ''); v_p public.team_people; v_ok boolean;
begin
  if p_action = 'find' then
    -- من يملك هذا الرقم أو البريد؟ (للتسجيل: حساب جديد أم إضافة مشروع لحساب موجود)
    select * into v_p from public.team_people where phone = v_ident or email = v_ident;
    return jsonb_build_object('user_id', v_p.user_id);
  elsif p_action = 'check' then
    -- التحقق من PIN مع حد للمحاولات الخاطئة
    if (select count(*) from public.team_attempts where ip = v_ip and not ok and at > now() - interval '15 minutes') >= 10
       or (select count(*) from public.team_attempts where ident = v_ident and not ok and at > now() - interval '15 minutes') >= 6 then
      return jsonb_build_object('error', 'محاولات خاطئة كثيرة. انتظر ربع ساعة ثم حاول مجدداً.');
    end if;
    select * into v_p from public.team_people where phone = v_ident or email = v_ident;
    v_ok := v_p.user_id is not null and v_pin ~ '^[0-9]{4,6}$' and v_p.pin_hash = extensions.crypt(v_pin, v_p.pin_hash);
    insert into public.team_attempts (ip, ident, ok) values (v_ip, left(v_ident, 254), v_ok);
    delete from public.team_attempts where at < now() - interval '1 day';
    if not v_ok then return jsonb_build_object('error', 'الرقم أو البريد أو الرمز السري غير صحيح.'); end if;
    return jsonb_build_object('user_id', v_p.user_id, 'email', (select email from auth.users where id = v_p.user_id));
  elsif p_action = 'register' then
    insert into public.team_people (user_id, name, phone, email, pin_hash)
    values ((p_args ->> 'user_id')::uuid, btrim(p_args ->> 'name'), nullif(p_args ->> 'phone', ''), nullif(lower(p_args ->> 'email'), ''),
            extensions.crypt(v_pin, extensions.gen_salt('bf', 8)));
    return jsonb_build_object('ok', true);
  elsif p_action = 'join' then
    return private.team_join_core(p_args ->> 'code', (p_args ->> 'user_id')::uuid);
  end if;
  raise exception 'طلب غير معروف';
end $$;
revoke all on function public.team_service(text, jsonb) from public, anon, authenticated;
grant execute on function public.team_service(text, jsonb) to service_role;

-- تغيير الرمز السري من داخل التطبيق
create or replace function public.team_pin_change(p_old text, p_new text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.team_people;
begin
  select * into v from public.team_people where user_id = auth.uid();
  if v.user_id is null then raise exception 'هذا الحساب ليس حساب موظف'; end if;
  if coalesce(p_new, '') !~ '^[0-9]{4,6}$' then raise exception 'الرمز السري من 4 إلى 6 أرقام'; end if;
  if p_new ~ '^(.)\1+$' or p_new in ('1234', '12345', '123456', '0123', '4321', '654321') then raise exception 'اختر رمزاً أصعب من هذا'; end if;
  if v.pin_hash <> extensions.crypt(coalesce(p_old, ''), v.pin_hash) then raise exception 'الرمز السري الحالي غير صحيح'; end if;
  update public.team_people set pin_hash = extensions.crypt(p_new, extensions.gen_salt('bf', 8)), updated_at = now() where user_id = v.user_id;
end $$;

-- ملفي: الاسم والتواصل والمشاريع
create or replace function public.team_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', p.name, 'phone', p.phone, 'email', p.email)
    from public.team_people p where p.user_id = auth.uid();
$$;

-- الحضور والانصراف
create or replace function public.team_clock(p_cafe uuid, p_in boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); a public.team_access; v_s timestamptz; v_late int := 0; v_id bigint;
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول'; end if;
  if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = v_uid and role <> 'owner')
     and not exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = v_uid and active) then
    raise exception 'لست موظفاً في هذا المشروع';
  end if;
  select * into a from public.team_access where cafe_id = p_cafe and user_id = v_uid;
  if a.suspended_at is not null then raise exception 'حسابك موقوف في هذا المشروع. تواصل مع الإدارة'; end if;
  if p_in then
    if exists (select 1 from public.team_attendance where cafe_id = p_cafe and user_id = v_uid and out_at is null) then raise exception 'بدأت دوامك من قبل'; end if;
    select w.s into v_s from private.team_shifts(coalesce(a.schedule, '{}'::jsonb), now()) w
     where now() between w.s - interval '1 hour' and w.e order by w.s limit 1;
    if coalesce(a.enforce_hours, false) and v_s is null and not coalesce(a.override_until > now(), false) then
      raise exception 'ليس هذا وقت دوامك. يمكنك البدء قبل موعدك بساعة على الأكثر، أو اطلب سماحاً من الإدارة';
    end if;
    if v_s is not null then v_late := greatest(0, floor(extract(epoch from now() - v_s) / 60))::int; end if;
    insert into public.team_attendance (cafe_id, user_id, shift_start, late_min) values (p_cafe, v_uid, v_s, v_late) returning id into v_id;
    if v_late >= 10 then perform private.push_fire('team', 'in:' || v_id); end if;
    return jsonb_build_object('in', true, 'late_min', v_late);
  end if;
  update public.team_attendance set out_at = now() where cafe_id = p_cafe and user_id = v_uid and out_at is null returning id into v_id;
  if v_id is null then raise exception 'لم تبدأ دوامك بعد'; end if;
  return jsonb_build_object('in', false);
end $$;

-- قائمة الفريق للإدارة
create or replace function public.team_list(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe);
begin
  return jsonb_build_object(
    'people', coalesce((select jsonb_agg(x order by x ->> 'name') from (
      select jsonb_build_object('user_id', u.user_id, 'name', coalesce(p.name, u.name), 'role', u.role,
        'phone', p.phone, 'email', coalesce(p.email, case when au.email not like '%@pin.primeview.app' then au.email end),
        'job', a.job, 'tools', a.tools, 'schedule', coalesce(a.schedule, '{}'::jsonb), 'enforce', coalesce(a.enforce_hours, false),
        'override_until', case when a.override_until > now() then a.override_until end, 'suspended', a.suspended_at is not null,
        'on_duty', private.team_on_duty(p_cafe, u.user_id),
        'clocked_in', (select t.in_at from public.team_attendance t where t.cafe_id = p_cafe and t.user_id = u.user_id and t.out_at is null),
        'last_seen', au.last_sign_in_at, 'since', u.since,
        'devices', (select count(*) from public.push_devices d where d.user_id = u.user_id and d.off_at is null),
        'push_seen', (select max(d.seen_at) from public.push_devices d where d.user_id = u.user_id and d.off_at is null),
        'team', p.user_id is not null,
        'mine', u.user_id = auth.uid(),
        'can_edit', u.user_id <> auth.uid() and u.role <> 'owner' and (v_me = 'owner' or u.role <> 'manager')) x
      from (select m.user_id, m.name, m.role::text role, m.created_at since from public.cafe_members m where m.cafe_id = p_cafe
            union all
            select h.user_id, h.name, h.kind, h.created_at from public.hall_staff h left join public.employees e on e.id = h.employee_id
             where h.cafe_id = p_cafe and h.active and (h.employee_id is null or (e.active and e.deleted_at is null))) u
      left join public.team_people p on p.user_id = u.user_id
      left join public.team_access a on a.cafe_id = p_cafe and a.user_id = u.user_id
      left join auth.users au on au.id = u.user_id) q), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'role', i.role, 'job', i.job, 'expires_at', i.expires_at) order by i.created_at desc)
      from public.team_invites i where i.cafe_id = p_cafe and i.used_at is null and i.revoked_at is null and i.expires_at > now()), '[]'::jsonb));
end $$;

-- تعديل دور الموظف وأدواته ودوامه
create or replace function public.team_save(p_cafe uuid, p_user uuid, p_role text, p_job text, p_tools text[], p_schedule jsonb, p_enforce boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe); v_cur text; v_tools text[];
begin
  select role::text into v_cur from public.cafe_members where cafe_id = p_cafe and user_id = p_user;
  if v_cur is null then select kind into v_cur from public.hall_staff where cafe_id = p_cafe and user_id = p_user and active; end if;
  if v_cur is null then raise exception 'الموظف غير موجود'; end if;
  if v_cur = 'owner' or p_user = auth.uid() then raise exception 'لا يمكن تعديل هذا الحساب من هنا'; end if;
  if v_me <> 'owner' and (v_cur = 'manager' or p_role = 'manager') then raise exception 'تعديل المديرين للمالك فقط'; end if;
  if not private.team_schedule_ok(p_schedule) then raise exception 'جدول الدوام غير صالح'; end if;
  if coalesce(p_enforce, false) and coalesce(p_schedule, '{}'::jsonb) = '{}'::jsonb then raise exception 'حدد أيام الدوام وأوقاته قبل تفعيل القفل خارج الدوام'; end if;
  -- الدور: بين أدوار الحساب (مدير/كاشير/مطبخ) أو بين أعمال الصالة، دون الخلط بينهما
  if v_cur in ('manager', 'cashier', 'kitchen') then
    if p_role not in ('manager', 'cashier', 'kitchen') then raise exception 'لا يمكن تحويل هذا الحساب إلى عامل صالة. أرسل له دعوة جديدة'; end if;
    update public.cafe_members set role = p_role::public.cafe_role where cafe_id = p_cafe and user_id = p_user;
  else
    if p_role not in ('waiter', 'charcoal', 'hall') then raise exception 'لا يمكن تحويل عامل الصالة إلى هذا الدور. أرسل له دعوة جديدة'; end if;
    update public.hall_staff set kind = p_role where cafe_id = p_cafe and user_id = p_user;
  end if;
  v_tools := private.team_clean_tools(p_role, p_tools);
  insert into public.team_access (cafe_id, user_id, job, tools, modules, schedule, enforce_hours)
  values (p_cafe, p_user, nullif(btrim(coalesce(p_job, '')), ''), v_tools, case when v_tools is not null then private.team_modules(v_tools) end, coalesce(p_schedule, '{}'::jsonb), coalesce(p_enforce, false))
  on conflict (cafe_id, user_id) do update set job = excluded.job, tools = excluded.tools, modules = excluded.modules,
    schedule = excluded.schedule, enforce_hours = excluded.enforce_hours, updated_at = now();
  perform private.audit(p_cafe, 'team_save', private.team_name(p_cafe, p_user), jsonb_build_object('role', p_role, 'tools', v_tools, 'enforce', p_enforce)::text);
end $$;

-- سماح مؤقت خارج الدوام (0 = إلغاء)
create or replace function public.team_override(p_cafe uuid, p_user uuid, p_hours integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe);
begin
  if p_hours is null or p_hours < 0 or p_hours > 24 then raise exception 'المدة من ساعة إلى 24 ساعة'; end if;
  if v_me <> 'owner' and exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user and role in ('owner', 'manager')) then raise exception 'للمالك فقط'; end if;
  insert into public.team_access (cafe_id, user_id, override_until) values (p_cafe, p_user, case when p_hours > 0 then now() + make_interval(hours => p_hours) end)
  on conflict (cafe_id, user_id) do update set override_until = excluded.override_until, updated_at = now();
  if p_hours > 0 then perform private.push_fire('team', 'grant:' || p_cafe || ':' || p_user); end if;
  perform private.audit(p_cafe, 'team_override', private.team_name(p_cafe, p_user), p_hours || ' ساعة');
end $$;

-- إيقاف الموظف أو إعادته (الإيقاف يُخرجه من كل أجهزته)
create or replace function public.team_suspend(p_cafe uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe);
begin
  if p_user = auth.uid() then raise exception 'لا يمكنك إيقاف نفسك'; end if;
  if exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user and (role = 'owner' or (role = 'manager' and v_me <> 'owner'))) then raise exception 'لا يمكن إيقاف هذا الحساب'; end if;
  if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user)
     and not exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = p_user) then raise exception 'الموظف غير موجود'; end if;
  insert into public.team_access (cafe_id, user_id, suspended_at) values (p_cafe, p_user, case when p_on then now() end)
  on conflict (cafe_id, user_id) do update set suspended_at = case when p_on then now() end, override_until = case when p_on then null else public.team_access.override_until end, updated_at = now();
  if p_on then
    update public.team_attendance set out_at = now() where cafe_id = p_cafe and user_id = p_user and out_at is null;
    -- إن لم يبقَ له مشروع آخر فعّال: نُخرجه من كل الأجهزة ونوقف إشعاراته
    if not exists (select 1 from public.cafe_members m where m.user_id = p_user and m.cafe_id <> p_cafe)
       and not exists (select 1 from public.hall_staff h where h.user_id = p_user and h.cafe_id <> p_cafe) then
      delete from auth.refresh_tokens where user_id = p_user::text;
      delete from auth.sessions where user_id = p_user;
      update public.push_devices set off_at = now() where user_id = p_user and off_at is null;
    end if;
  end if;
  perform private.audit(p_cafe, case when p_on then 'team_suspend' else 'team_resume' end, private.team_name(p_cafe, p_user), '');
end $$;

-- إشعار تجربة لموظف (يرى المدير هل له أجهزة مفعّلة)
create or replace function public.team_push_test(p_cafe uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  perform private.team_admin(p_cafe);
  if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user)
     and not exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = p_user and active) then raise exception 'الموظف غير موجود'; end if;
  select count(*) into v_n from public.push_devices where user_id = p_user and off_at is null and 'team' = any (kinds);
  if v_n > 0 then perform private.push_fire('team', 'test:' || p_cafe || ':' || p_user); end if;
  return jsonb_build_object('devices', v_n);
end $$;

-- سجل الحضور
create or replace function public.team_attendance_list(p_cafe uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.team_admin(p_cafe);
  if p_to < p_from or p_to - p_from > 92 then raise exception 'اختر مدة حتى 3 أشهر'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'user_id', t.user_id,
      'name', coalesce(p.name, m.name, h.name), 'in_at', t.in_at, 'out_at', t.out_at, 'late_min', t.late_min,
      'minutes', floor(extract(epoch from coalesce(t.out_at, now()) - t.in_at) / 60)) order by t.in_at desc)
    from public.team_attendance t
    left join public.team_people p on p.user_id = t.user_id
    left join public.cafe_members m on m.cafe_id = t.cafe_id and m.user_id = t.user_id
    left join public.hall_staff h on h.cafe_id = t.cafe_id and h.user_id = t.user_id
   where t.cafe_id = p_cafe and t.in_at >= (p_from::timestamp at time zone 'Asia/Damascus') and t.in_at < ((p_to + 1)::timestamp at time zone 'Asia/Damascus')), '[]'::jsonb);
end $$;

-- ---------- تنبيه التأخر (كل 5 دقائق) ----------
create or replace function private.team_late_scan() returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_id bigint;
begin
  for r in
    select a.cafe_id, a.user_id, w.s from public.team_access a
      cross join lateral private.team_shifts(a.schedule, now()) w
     where a.suspended_at is null and a.schedule <> '{}'::jsonb
       and now() between w.s + interval '10 minutes' and w.s + interval '40 minutes'
       and not exists (select 1 from public.team_attendance t where t.cafe_id = a.cafe_id and t.user_id = a.user_id and t.in_at > w.s - interval '2 hours')
  loop
    v_id := null;
    insert into public.team_alerts (cafe_id, user_id, kind, shift_start) values (r.cafe_id, r.user_id, 'late', r.s)
    on conflict do nothing returning id into v_id;
    if v_id is not null then perform private.push_fire('team', 'late:' || v_id); end if;
  end loop;
  delete from public.team_alerts where created_at < now() - interval '60 days';
end $$;

do $$ begin
  perform cron.unschedule('pc-team-late') where exists (select 1 from cron.job where jobname = 'pc-team-late');
  perform cron.schedule('pc-team-late', '*/5 * * * *', 'select private.team_late_scan()');
end $$;

-- ---------- الإشعارات ----------
create or replace function private.push_team(p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare k text := split_part(p_id, ':', 1); v_cafe uuid; v_user uuid; v_name text; v_biz text; v_t public.team_attendance; v_al public.team_alerts; v_boss jsonb;
begin
  if k in ('test', 'grant') then
    v_cafe := split_part(p_id, ':', 2)::uuid; v_user := split_part(p_id, ':', 3)::uuid;
    select name into v_biz from public.cafes where id = v_cafe;
    if k = 'test' then
      return jsonb_build_object('title', 'تجربة الإشعارات: وصلت', 'body', v_biz || ' · الإشعارات تعمل على هذا الجهاز.', 'path', '', 'cafe', v_cafe, 'tag', 'team-test', 'ttl', 600, 'users', jsonb_build_array(v_user));
    end if;
    return jsonb_build_object('title', 'سُمح لك بالعمل الآن', 'body', v_biz || ' · فتحت الإدارة أدواتك خارج الدوام لفترة مؤقتة.', 'path', '', 'cafe', v_cafe, 'tag', 'team-grant', 'ttl', 3600, 'users', jsonb_build_array(v_user));
  end if;
  if k = 'in' then
    select * into v_t from public.team_attendance where id = split_part(p_id, ':', 2)::bigint;
    if v_t.id is null then return null; end if;
    v_cafe := v_t.cafe_id; v_user := v_t.user_id;
  elsif k = 'late' then
    select * into v_al from public.team_alerts where id = split_part(p_id, ':', 2)::bigint;
    if v_al.id is null or exists (select 1 from public.team_attendance t where t.cafe_id = v_al.cafe_id and t.user_id = v_al.user_id and t.in_at > v_al.shift_start - interval '2 hours') then return null; end if;
    v_cafe := v_al.cafe_id; v_user := v_al.user_id;
  else
    return null;
  end if;
  v_name := private.team_name(v_cafe, v_user);
  select name into v_biz from public.cafes where id = v_cafe;
  select to_jsonb(array_agg(user_id)) into v_boss from public.cafe_members where cafe_id = v_cafe and role in ('owner', 'manager') and user_id <> v_user;
  if k = 'in' then
    return jsonb_build_object('title', 'بدأ دوامه متأخراً: ' || v_name, 'body', v_biz || ' · تأخر ' || v_t.late_min || ' دقيقة.', 'path', 'team', 'cafe', v_cafe, 'tag', 'team-in-' || v_t.id, 'ttl', 7200, 'users', v_boss);
  end if;
  return jsonb_build_object('title', 'لم يبدأ دوامه بعد: ' || v_name,
    'body', v_biz || ' · موعده ' || to_char(v_al.shift_start at time zone 'Asia/Damascus', 'HH24:MI') || '، ولم يضغط «بدء الدوام».',
    'path', 'team', 'cafe', v_cafe, 'tag', 'team-late-' || v_al.id, 'ttl', 7200, 'users', v_boss);
end $$;

create or replace function private.push_message(p_kind text, p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'report' then private.push_report(split_part(p_id, ':', 1)::uuid, split_part(p_id, ':', 2)::date)
    when 'support' then private.push_support(p_id::uuid)
    when 'team' then private.push_team(p_id)
    else private.push_build(p_kind, p_id) end;
$$;

-- لا تصل إشعارات العمل (الطلبات والنداءات) لمن هو خارج دوامه أو موقوف
create or replace function private.push_targets(p_kind text, p_users jsonb) returns setof public.push_devices
language sql stable security definer set search_path = '' as $$
  select d.* from public.push_devices d
   where d.off_at is null and p_kind = any (d.kinds) and d.app = case when p_kind in ('lead', 'support') then 'admin' else 'cash' end
     and d.user_id in (select x::uuid from jsonb_array_elements_text(case when jsonb_typeof(p_users) = 'array' then p_users else '[]'::jsonb end) x where x is not null)
     and (p_kind not in ('order', 'call') or not exists (
       select 1 from public.team_access a where a.user_id = d.user_id and (a.suspended_at is not null or not private.team_on_duty(a.cafe_id, a.user_id))
         and (a.cafe_id in (select m.cafe_id from public.cafe_members m where m.user_id = d.user_id) or a.cafe_id in (select h.cafe_id from public.hall_staff h where h.user_id = d.user_id))));
$$;

-- السماح بنوع الإشعار 'team' على الأجهزة
create or replace function public.push_on(p_app text, p_endpoint text, p_p256dh text, p_auth text, p_kinds text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول'; end if;
  if p_app not in ('cash', 'admin') or p_app is null then raise exception 'بيانات غير صالحة'; end if;
  if p_app = 'admin' and not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  if coalesce(p_endpoint, '') !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' or char_length(p_endpoint) > 1000 then
    raise exception 'هذا المتصفح غير مدعوم للإشعارات';
  end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'بيانات غير صالحة'; end if;
  if not coalesce(p_kinds, '{}') <@ array['order', 'call', 'approval', 'report', 'lead', 'support', 'team'] then raise exception 'بيانات غير صالحة'; end if;
  if (select count(*) from public.push_devices where user_id = v_uid and off_at is null and endpoint <> p_endpoint) >= 10 then
    raise exception 'الإشعارات مفعّلة على 10 أجهزة. أوقفها على جهاز قديم أولاً';
  end if;
  insert into public.push_devices (user_id, app, endpoint, p256dh, auth, kinds) values (v_uid, p_app, p_endpoint, p_p256dh, p_auth, coalesce(p_kinds, '{}'))
  on conflict (endpoint) do update set user_id = v_uid, app = excluded.app, p256dh = excluded.p256dh, auth = excluded.auth, kinds = excluded.kinds,
    seen_at = now(), off_at = null, fails = 0;
end $$;

-- الأجهزة المفعّلة الآن تستقبل إشعارات الفريق أيضاً
update public.push_devices set kinds = array_append(kinds, 'team') where app = 'cash' and off_at is null and not ('team' = any (kinds));

-- ---------- الصلاحيات ----------
revoke all on function public.team_invite_create(uuid, text, text, text, text[], jsonb, boolean), public.team_invite_revoke(uuid, bigint),
  public.team_pin_change(text, text), public.team_me(), public.team_clock(uuid, boolean), public.team_list(uuid),
  public.team_save(uuid, uuid, text, text, text[], jsonb, boolean), public.team_override(uuid, uuid, integer), public.team_suspend(uuid, uuid, boolean),
  public.team_push_test(uuid, uuid), public.team_attendance_list(uuid, date, date), public.team_invite_peek(text) from public, anon;
grant execute on function public.team_invite_create(uuid, text, text, text, text[], jsonb, boolean), public.team_invite_revoke(uuid, bigint),
  public.team_pin_change(text, text), public.team_me(), public.team_clock(uuid, boolean), public.team_list(uuid),
  public.team_save(uuid, uuid, text, text, text[], jsonb, boolean), public.team_override(uuid, uuid, integer), public.team_suspend(uuid, uuid, boolean),
  public.team_push_test(uuid, uuid), public.team_attendance_list(uuid, date, date) to authenticated;
grant execute on function public.team_invite_peek(text) to anon, authenticated;
