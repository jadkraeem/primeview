-- =========================================================
-- pv_0018: نداءات الطاولات (الكرسون، الفحم، الحساب)، وعمّال الصالة، والدخول برمز PIN
-- - الزبون يرسل النداء من منيو الطاولة (دون حساب)، مع حماية من التكرار والإغراق.
-- - الكاشير والمدير والمالك يرون كل النداءات. عمّال الصالة (كرسون/أراكيل) ليسوا أعضاء في الفريق:
--   لا يصلون إلى أي شيء غير نداءاتهم (ولا تنطبق عليهم صلاحيات الأدوار الأخرى أبداً).
-- - رمز PIN (٦ أرقام، مشفّر bcrypt) لعمّال الصالة وللمطبخ. الدخول عبر الدالة الطرفية pin-login فقط،
--   مع حدّ للمحاولات الفاشلة لكل جهاز ولكل مقهى.
-- =========================================================

-- ---------------------------------------------------------
-- الإعدادات والنداءات
-- ---------------------------------------------------------
create table if not exists public.call_settings (
  cafe_id    uuid primary key references public.cafes (id) on delete cascade,
  waiter     boolean not null default true,    -- «نادِ الكرسون»
  charcoal   boolean not null default false,   -- «غيّر الفحم» (للمقاهي التي فيها أراكيل)
  bill       boolean not null default true,    -- «اطلب الحساب»
  updated_at timestamptz not null default now()
);

create table if not exists public.table_calls (
  id           bigint generated always as identity primary key,
  cafe_id      uuid not null references public.cafes (id) on delete cascade,
  table_no     integer not null check (table_no between 1 and 200),
  kind         text not null check (kind in ('waiter', 'charcoal', 'bill')),
  created_at   timestamptz not null default now(),
  done_at      timestamptz,
  done_by      uuid references auth.users (id) on delete set null,
  done_by_name text not null default ''
);
create index if not exists table_calls_open_idx on public.table_calls (cafe_id, created_at desc) where done_at is null;
create index if not exists table_calls_cafe_idx on public.table_calls (cafe_id, created_at desc);
create index if not exists table_calls_done_by_idx on public.table_calls (done_by);

-- عمّال الصالة: حساب دخول برمز فقط، مربوط بموظف في «الرواتب»
create table if not exists public.hall_staff (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  employee_id bigint references public.employees (id) on delete set null,
  name        text not null default '' check (char_length(name) <= 60),
  kind        text not null check (kind in ('waiter', 'charcoal', 'hall')),   -- hall = كرسون وأراكيل
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
create index if not exists hall_staff_cafe_idx on public.hall_staff (cafe_id);
create unique index if not exists hall_staff_employee_uq on public.hall_staff (employee_id) where employee_id is not null;

-- رموز الدخول (للصالة والمطبخ). pin_hash فارغ = الرمز ملغى
create table if not exists public.pin_accounts (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  cafe_id     uuid not null references public.cafes (id) on delete cascade,
  employee_id bigint references public.employees (id) on delete set null,
  kind        text not null check (kind in ('kitchen', 'waiter', 'charcoal', 'hall')),
  pin_hash    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists pin_accounts_cafe_idx on public.pin_accounts (cafe_id);
create index if not exists pin_accounts_employee_idx on public.pin_accounts (employee_id);

create table if not exists public.pin_attempts (
  id      bigint generated always as identity primary key,
  cafe_id uuid references public.cafes (id) on delete cascade,
  ip      text not null default '',
  ok      boolean not null,
  at      timestamptz not null default now()
);
create index if not exists pin_attempts_ip_idx on public.pin_attempts (ip, at desc);
create index if not exists pin_attempts_cafe_idx on public.pin_attempts (cafe_id, at desc);

alter table public.call_settings enable row level security;
alter table public.table_calls enable row level security;
alter table public.hall_staff enable row level security;
alter table public.pin_accounts enable row level security;
alter table public.pin_attempts enable row level security;
revoke all on public.call_settings, public.table_calls, public.hall_staff, public.pin_accounts, public.pin_attempts from anon, authenticated;

-- ---------------------------------------------------------
-- مساعدات
-- ---------------------------------------------------------
create or replace function private.call_cfg(p_cafe uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('waiter', s.waiter, 'charcoal', s.charcoal, 'bill', s.bill) from public.call_settings s where s.cafe_id = p_cafe),
                  '{"waiter": true, "charcoal": false, "bill": true}'::jsonb)
$$;

/** عامل الصالة الحالي في هذا المقهى (فعّال، وموظفه غير متوقف ولا محذوف) */
create or replace function private.hall_kind(p_cafe uuid) returns text
language sql stable security definer set search_path = '' as $$
  select h.kind from public.hall_staff h
    left join public.employees e on e.id = h.employee_id
   where h.user_id = auth.uid() and h.cafe_id = p_cafe and h.active
     and (h.employee_id is null or (e.active and e.deleted_at is null))
$$;

/** من يرى النداءات: الكاشير والمدير والمالك (كل الأنواع)، وعامل الصالة (أنواعه). يرجع النوع: staff أو waiter أو charcoal أو hall */
create or replace function private.calls_assert(p_cafe uuid) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_role public.cafe_role := private.member_role(p_cafe); v_hall text;
begin
  if not private.orders_on(p_cafe) then raise exception 'النداءات غير مفعّلة في باقة هذا المقهى'; end if;
  if v_role in ('owner', 'manager', 'cashier') then return 'staff'; end if;
  v_hall := private.hall_kind(p_cafe);
  if v_hall is not null then return v_hall; end if;
  raise exception 'ليست لديك صلاحية على نداءات هذا المقهى';
end;
$$;

create or replace function private.call_kinds(p_who text) returns text[]
language sql immutable set search_path = '' as $$
  select case p_who when 'waiter' then array['waiter', 'bill'] when 'charcoal' then array['charcoal']
                    else array['waiter', 'charcoal', 'bill'] end
$$;

-- ---------------------------------------------------------
-- الزبون (دون حساب)
-- ---------------------------------------------------------
/** ما يظهر في منيو الطاولة: الأزرار المفعّلة، والنداءات المفتوحة لهذه الطاولة */
create or replace function public.public_calls(p_slug text, p_table integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_cafe uuid;
begin
  select id into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe is null or not private.orders_on(v_cafe) or not private.has_menu_public(v_cafe)
     or p_table is null or p_table not between 1 and (private.order_cfg(v_cafe)).tables then
    return jsonb_build_object('enabled', null);
  end if;
  return jsonb_build_object('enabled', private.call_cfg(v_cafe),
    'open', coalesce((select jsonb_agg(distinct kind) from public.table_calls
                       where cafe_id = v_cafe and table_no = p_table and done_at is null and created_at > now() - interval '30 minutes'), '[]'::jsonb));
end;
$$;

create or replace function public.public_call(p_slug text, p_table integer, p_kind text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cafe uuid;
begin
  select id into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe is null or not private.orders_on(v_cafe) or not private.has_menu_public(v_cafe) then
    raise exception 'النداء غير متاح الآن. اطلب من الموظف مباشرة.';
  end if;
  if p_kind not in ('waiter', 'charcoal', 'bill') or not coalesce((private.call_cfg(v_cafe)->>p_kind)::boolean, false) then
    raise exception 'هذا النداء غير متاح في هذا المقهى.';
  end if;
  if p_table is null or p_table not between 1 and (private.order_cfg(v_cafe)).tables then
    raise exception 'رقم الطاولة غير معروف. امسح الرمز الموجود على طاولتك.';
  end if;
  -- النداء نفسه مفتوح: لا نكرّره
  if exists (select 1 from public.table_calls where cafe_id = v_cafe and table_no = p_table and kind = p_kind
               and done_at is null and created_at > now() - interval '30 minutes') then
    return jsonb_build_object('ok', true, 'repeated', true);
  end if;
  -- حماية من الإغراق
  if (select count(*) from public.table_calls where cafe_id = v_cafe and table_no = p_table and created_at > now() - interval '5 minutes') >= 6
     or (select count(*) from public.table_calls where cafe_id = v_cafe and created_at > now() - interval '1 minute') >= 40 then
    raise exception 'وصلت نداءات كثيرة. سيأتيك الموظف قريباً.';
  end if;
  insert into public.table_calls (cafe_id, table_no, kind) values (v_cafe, p_table, p_kind);
  begin
    perform realtime.send(jsonb_build_object('kind', p_kind, 'table', p_table), 'call', 'orders:' || v_cafe::text, false);
  exception when others then null;
  end;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------
-- الموظفون
-- ---------------------------------------------------------
/** النداءات المفتوحة (آخر 3 ساعات) وما أُغلق في آخر 10 دقائق */
create or replace function public.calls_list(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_who text := private.calls_assert(p_cafe); v_kinds text[] := private.call_kinds(v_who);
begin
  return jsonb_build_object('who', v_who, 'settings', private.call_cfg(p_cafe), 'now', now(),
    'calls', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'table', c.table_no, 'kind', c.kind, 'at', c.created_at,
                 'done_at', c.done_at, 'by', c.done_by_name) order by c.done_at is not null, c.created_at)
      from public.table_calls c
     where c.cafe_id = p_cafe and c.kind = any (v_kinds)
       and ((c.done_at is null and c.created_at > now() - interval '3 hours') or c.done_at > now() - interval '10 minutes')), '[]'::jsonb));
end;
$$;

create or replace function public.call_done(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_who text := private.calls_assert(p_cafe); v_c public.table_calls;
begin
  select * into v_c from public.table_calls where id = p_id and cafe_id = p_cafe for update;
  if v_c.id is null then raise exception 'النداء غير موجود'; end if;
  if not v_c.kind = any (private.call_kinds(v_who)) then raise exception 'هذا النداء ليس من مهامك'; end if;
  if v_c.done_at is not null then return; end if;
  update public.table_calls set done_at = now(), done_by = auth.uid(),
    done_by_name = coalesce(nullif(private.my_name(p_cafe), ''), (select name from public.hall_staff where user_id = auth.uid()), '')
   where id = v_c.id;
  begin
    perform realtime.send('{}'::jsonb, 'call', 'orders:' || p_cafe::text, false);
  exception when others then null;
  end;
end;
$$;

create or replace function public.calls_settings_save(p_cafe uuid, p_waiter boolean, p_charcoal boolean, p_bill boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform private.orders_assert_staff(p_cafe, true);
  if not coalesce(private.member_role(p_cafe) in ('owner', 'manager'), false) then raise exception 'إعدادات النداءات للمالك أو المدير فقط'; end if;
  insert into public.call_settings (cafe_id, waiter, charcoal, bill, updated_at)
  values (p_cafe, coalesce(p_waiter, false), coalesce(p_charcoal, false), coalesce(p_bill, false), now())
  on conflict (cafe_id) do update set waiter = excluded.waiter, charcoal = excluded.charcoal, bill = excluded.bill, updated_at = now();
  return private.call_cfg(p_cafe);
end;
$$;

/** شاشة الصالة: بيانات المقهى للعامل الذي دخل برمزه */
create or replace function public.hall_me() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
           'member_name', h.name, 'kind', h.kind, 'role', 'hall')
    from public.hall_staff h join public.cafes c on c.id = h.cafe_id
    left join public.employees e on e.id = h.employee_id
   where h.user_id = auth.uid() and h.active and (h.employee_id is null or (e.active and e.deleted_at is null))
$$;

-- ---------------------------------------------------------
-- رموز الدخول
-- ---------------------------------------------------------
/** حالة الرموز لموظفي المقهى (للمالك) */
create or replace function public.pin_status(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'رموز الدخول للمالك فقط'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('employee_id', p.employee_id, 'kind', p.kind, 'updated_at', p.updated_at))
    from public.pin_accounts p where p.cafe_id = p_cafe and p.pin_hash is not null and p.employee_id is not null), '[]'::jsonb);
end;
$$;

/** إلغاء رمز موظف (المالك): يتوقف دخوله بالرمز فوراً، وعامل الصالة يتوقف وصوله للنداءات */
create or replace function public.pin_remove(p_cafe uuid, p_employee bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_p public.pin_accounts;
begin
  if private.member_role(p_cafe) is distinct from 'owner' then raise exception 'رموز الدخول للمالك فقط'; end if;
  update public.pin_accounts set pin_hash = null, updated_at = now()
   where cafe_id = p_cafe and employee_id = p_employee and pin_hash is not null returning * into v_p;
  if v_p.user_id is null then raise exception 'لا يوجد رمز لهذا الموظف'; end if;
  update public.hall_staff set active = false where user_id = v_p.user_id;
  perform private.audit(p_cafe, 'إلغاء رمز دخول', (select name from public.employees where id = p_employee), '');
end;
$$;

/** تجهيز رمز موظف — للدالة الطرفية فقط (service_role)، بعد أن تتحقق أن p_actor مالك.
 *  p_kind: kitchen أو waiter أو charcoal أو hall. إذا احتاج الموظف حساباً جديداً ترجع need_user،
 *  فتنشئه الدالة الطرفية وتعيد النداء مع p_new_user. */
create or replace function public.pin_provision(p_actor uuid, p_cafe uuid, p_employee bigint, p_kind text, p_pin text, p_new_user uuid default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_e    public.employees;
  v_user uuid;
  v_role public.cafe_role;
  v_old  public.pin_accounts;
  v_name text;
begin
  if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_actor and role = 'owner') then
    return jsonb_build_object('error', 'رموز الدخول للمالك فقط.');
  end if;
  if p_kind not in ('kitchen', 'waiter', 'charcoal', 'hall') then return jsonb_build_object('error', 'اختر عمل الموظف.'); end if;
  if p_pin is null or p_pin !~ '^[0-9]{6}$' then return jsonb_build_object('error', 'الرمز ٦ أرقام.'); end if;
  if p_pin ~ '^(.)\1{5}$' or p_pin in ('123456', '654321', '012345', '543210', '123123', '112233') then
    return jsonb_build_object('error', 'هذا الرمز سهل التخمين. اختر رمزاً آخر أو اضغط «ولّد».');
  end if;
  select * into v_e from public.employees where id = p_employee and cafe_id = p_cafe and deleted_at is null for update;
  if v_e.id is null then return jsonb_build_object('error', 'الموظف غير موجود.'); end if;
  if not v_e.active then return jsonb_build_object('error', 'الموظف متوقف عن العمل.'); end if;
  select * into v_old from public.pin_accounts where cafe_id = p_cafe and employee_id = v_e.id;
  -- الرمز فريد داخل المقهى (حتى يعرف النظام صاحبه). يُفحص قبل إنشاء أي حساب
  if exists (select 1 from public.pin_accounts where cafe_id = p_cafe and pin_hash is not null
               and user_id is distinct from coalesce(v_old.user_id, v_e.member_user_id, p_new_user)
               and pin_hash = extensions.crypt(p_pin, pin_hash)) then
    return jsonb_build_object('error', 'هذا الرمز مستخدم لموظف آخر. اختر رمزاً غيره أو اضغط «ولّد».');
  end if;

  -- الحساب: الموجود، أو حساب المطبخ المربوط، أو حساب جديد
  if v_old.user_id is not null then
    if (v_old.kind = 'kitchen') <> (p_kind = 'kitchen') then
      return jsonb_build_object('error', 'لا يمكن تحويل حساب المطبخ إلى الصالة أو العكس. ألغِ الرمز الحالي، وأزله من «الموظفون» إن لزم.');
    end if;
    v_user := v_old.user_id;
  elsif p_kind = 'kitchen' and v_e.member_user_id is not null then
    select role into v_role from public.cafe_members where cafe_id = p_cafe and user_id = v_e.member_user_id;
    if v_role is distinct from 'kitchen' then
      return jsonb_build_object('error', 'هذا الموظف مربوط بحساب ' || coalesce(case v_role when 'owner' then 'المالك' when 'manager' then 'مدير' when 'cashier' then 'كاشير' end, 'غير معروف') ||
        ' يدخل بالبريد وكلمة المرور. الرمز للمطبخ والصالة فقط.');
    end if;
    v_user := v_e.member_user_id;
  elsif p_kind <> 'kitchen' and v_e.member_user_id is not null then
    return jsonb_build_object('error', 'هذا الموظف له حساب دخول بالبريد في الفريق. رمز الصالة لمن ليس له حساب.');
  elsif p_new_user is null then
    return jsonb_build_object('need_user', true, 'name', v_e.name);
  else
    v_user := p_new_user;
    if p_kind = 'kitchen' then
      insert into public.cafe_members (cafe_id, user_id, role, name) values (p_cafe, v_user, 'kitchen', left(v_e.name, 60));
      update public.employees set member_user_id = v_user, updated_at = now() where id = v_e.id;
    else
      insert into public.hall_staff (user_id, cafe_id, employee_id, name, kind) values (v_user, p_cafe, v_e.id, left(v_e.name, 60), p_kind);
    end if;
  end if;

  insert into public.pin_accounts (user_id, cafe_id, employee_id, kind, pin_hash, updated_at)
  values (v_user, p_cafe, v_e.id, p_kind, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)), now())
  on conflict (user_id) do update set kind = excluded.kind, pin_hash = excluded.pin_hash, employee_id = excluded.employee_id, updated_at = now();
  update public.hall_staff set kind = p_kind, active = true, name = left(v_e.name, 60) where user_id = v_user and p_kind <> 'kitchen';

  select coalesce(nullif(m.name, ''), 'المالك') into v_name from public.cafe_members m where m.cafe_id = p_cafe and m.user_id = p_actor;
  insert into public.audit_log (cafe_id, by_user, by_name, by_role, action, subject, details)
  values (p_cafe, p_actor, v_name, 'owner', 'تعيين رمز دخول', v_e.name,
          case p_kind when 'kitchen' then 'المطبخ' when 'waiter' then 'كرسون' when 'charcoal' then 'أراكيل' else 'كرسون وأراكيل' end);
  return jsonb_build_object('ok', true, 'user_id', v_user);
end;
$$;

/** الدخول بالرمز — للدالة الطرفية فقط. يرجع { email, kind } أو { error } */
create or replace function public.pin_login(p_slug text, p_pin text, p_ip text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_cafe uuid; v_ip text := left(coalesce(p_ip, ''), 60); v_p public.pin_accounts; v_ok boolean := false; v_email text;
begin
  select id into v_cafe from public.cafes where slug = lower(btrim(coalesce(p_slug, '')));
  if v_cafe is null then return jsonb_build_object('error', 'رابط المقهى غير صحيح. اطلب الرابط من صاحب المقهى.'); end if;
  if (select count(*) from public.pin_attempts where ip = v_ip and not ok and at > now() - interval '15 minutes') >= 8
     or (select count(*) from public.pin_attempts where cafe_id = v_cafe and not ok and at > now() - interval '15 minutes') >= 40 then
    return jsonb_build_object('error', 'محاولات خاطئة كثيرة. انتظر ربع ساعة ثم حاول مجدداً.');
  end if;
  if p_pin is not null and p_pin ~ '^[0-9]{6}$' then
    select p.* into v_p from public.pin_accounts p
      left join public.employees e on e.id = p.employee_id
     where p.cafe_id = v_cafe and p.pin_hash is not null and p.pin_hash = extensions.crypt(p_pin, p.pin_hash)
       and (p.employee_id is null or (e.active and e.deleted_at is null))
       and (case when p.kind = 'kitchen' then exists (select 1 from public.cafe_members m where m.cafe_id = v_cafe and m.user_id = p.user_id and m.role = 'kitchen')
                 else exists (select 1 from public.hall_staff h where h.user_id = p.user_id and h.active) end)
     limit 1;
    v_ok := v_p.user_id is not null;
  end if;
  insert into public.pin_attempts (cafe_id, ip, ok) values (v_cafe, v_ip, v_ok);
  if not v_ok then return jsonb_build_object('error', 'الرمز غير صحيح.'); end if;
  select email into v_email from auth.users where id = v_p.user_id;
  return jsonb_build_object('email', v_email, 'kind', v_p.kind);
end;
$$;

revoke all on function private.call_cfg(uuid), private.hall_kind(uuid), private.calls_assert(uuid), private.call_kinds(text) from public, anon, authenticated;
revoke all on function public.public_calls(text, integer), public.public_call(text, integer, text), public.calls_list(uuid), public.call_done(uuid, bigint),
  public.calls_settings_save(uuid, boolean, boolean, boolean), public.hall_me(), public.pin_status(uuid), public.pin_remove(uuid, bigint),
  public.pin_provision(uuid, uuid, bigint, text, text, uuid), public.pin_login(text, text, text) from public, anon, authenticated;
grant execute on function public.public_calls(text, integer), public.public_call(text, integer, text) to anon, authenticated;
grant execute on function public.calls_list(uuid), public.call_done(uuid, bigint), public.calls_settings_save(uuid, boolean, boolean, boolean),
  public.hall_me(), public.pin_status(uuid), public.pin_remove(uuid, bigint) to authenticated;
grant execute on function public.pin_provision(uuid, uuid, bigint, text, text, uuid), public.pin_login(text, text, text) to service_role;
