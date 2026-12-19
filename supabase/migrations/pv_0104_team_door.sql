-- =========================================================
-- pv_0104: باب العمال لكل الأنشطة — قفل الشبكة، والإغلاق بعد الدوام، والبصمة، والتذكير كل دقيقة، والراتب
--   • إعدادات لكل نشاط (private.team_door) يتحكم بها المالك وحده من «الفريق ← الدخول والإشعارات».
--   • القفل الحقيقي هنا: team_on_duty و team_net_ok داخل member_role و has_module و hall_kind.
--   • الافتراضي: التذكير والبصمة والقفل بالرمز وإظهار الراتب مفعّلة، وقفل الشبكة والإغلاق والإلزام مطفأة.
--   • المالك يرى رقم العامل أو بريده ورمزه السري، إلا إذا كان العامل يعمل في مكان لا يملكه هذا المالك.
--   • كل الأوقات بتوقيت دمشق من ساعة الخادم.
-- =========================================================

create table if not exists private.team_door (
  cafe_id uuid primary key references public.cafes(id) on delete cascade,
  net_lock boolean not null default false,    -- العمال من شبكة المحل فقط
  close_end boolean not null default false,   -- إغلاق التطبيق خارج الدوام
  grace_min int not null default 0 check (grace_min between 0 and 120),
  remind boolean not null default true,       -- تنبيه قبل الدوام
  remind_min int not null default 15 check (remind_min between 5 and 120),
  bio boolean not null default true,
  pin_lock boolean not null default true,     -- طلب الرمز أو البصمة عند فتح التطبيق
  nag boolean not null default true,          -- تكرار الإشعار حتى الاستلام
  nag_min int not null default 1 check (nag_min between 1 and 15),
  nag_max int not null default 10 check (nag_max between 1 and 30),
  nag_calls boolean not null default true,    -- نداءات الطاولات
  nag_orders boolean not null default true,   -- طلبات الزبائن التي لم تُقبل
  push_must boolean not null default false,
  sound_must boolean not null default false,
  show_pay boolean not null default true,
  updated_at timestamptz not null default now());
create table if not exists private.team_secret (id int primary key check (id = 1), key text not null);
insert into private.team_secret values (1, encode(extensions.gen_random_bytes(32), 'hex')) on conflict do nothing;
create table if not exists private.team_pins (user_id uuid primary key references auth.users(id) on delete cascade, pin_enc bytea not null, updated_at timestamptz not null default now());
create table if not exists private.team_bio (
  id text primary key, user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('web', 'app')), public_key text not null, counter bigint not null default 0,
  device text, created_at timestamptz not null default now(), last_used timestamptz);
create index if not exists team_bio_user on private.team_bio (user_id);
create table if not exists private.team_bio_challenges (id uuid primary key default gen_random_uuid(), challenge text not null, user_id uuid, created_at timestamptz not null default now());
create table if not exists private.team_nag_orders (order_id bigint primary key references public.orders(id) on delete cascade, n int not null default 1, at timestamptz not null default now());
alter table private.team_door enable row level security;
alter table private.team_secret enable row level security;
alter table private.team_pins enable row level security;
alter table private.team_bio enable row level security;
alter table private.team_bio_challenges enable row level security;
alter table private.team_nag_orders enable row level security;
revoke all on private.team_door, private.team_secret, private.team_pins, private.team_bio, private.team_bio_challenges, private.team_nag_orders from public, anon, authenticated;

alter table public.team_access add column if not exists strict boolean;   -- يخضع لقفل الشبكة والإغلاق؟ (null: العمال نعم، المدير والكاشير لا)
alter table public.table_calls add column if not exists seen_at timestamptz, add column if not exists seen_by_name text,
  add column if not exists nag_n int not null default 0, add column if not exists nag_at timestamptz;

/** إعدادات النشاط، أو الافتراضي إن لم يضبطها المالك بعد */
create or replace function private.team_door_cfg(p_cafe uuid) returns private.team_door
language sql stable security definer set search_path = '' as $$
  select coalesce((select d from private.team_door d where d.cafe_id = p_cafe),
    row(p_cafe, false, false, 0, true, 15, true, true, true, 1, 10, true, true, false, false, true, now())::private.team_door) $$;

create or replace function private.team_is_strict(p_cafe uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select a.strict from public.team_access a where a.cafe_id = p_cafe and a.user_id = p_user),
    not exists (select 1 from public.cafe_members m where m.cafe_id = p_cafe and m.user_id = p_user and m.role in ('owner', 'manager', 'cashier'))) $$;

/** الإغلاق خارج الدوام يشمل هذا الموظف؟ (مفعّل في النشاط، وله جدول دوام) */
create or replace function private.team_closes(p_cafe uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select d.close_end from private.team_door d where d.cafe_id = p_cafe), false)
     and exists (select 1 from public.team_access a where a.cafe_id = p_cafe and a.user_id = p_user and a.schedule <> '{}'::jsonb)
     and private.team_is_strict(p_cafe, p_user) $$;

create or replace function private.team_on_duty(p_cafe uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when a.suspended_at is not null then false
      when a.override_until > now() then true
      -- الإغلاق بعد الدوام: يفتح قبل الموعد بنصف ساعة، ويُغلق عند نهايته ولو نسي العامل «إنهاء الدوام»
      when private.team_closes(p_cafe, p_user) then exists (select 1 from private.team_shifts(a.schedule, now()) w
        where now() >= w.s - interval '30 minutes' and now() < w.e + make_interval(mins => (private.team_door_cfg(p_cafe)).grace_min))
      when not a.enforce_hours then true
      when exists (select 1 from public.team_attendance t where t.cafe_id = a.cafe_id and t.user_id = a.user_id and t.out_at is null and t.in_at > now() - interval '16 hours') then true
      else exists (select 1 from private.team_shifts(a.schedule, now()) w where now() between w.s - interval '30 minutes' and w.e + interval '30 minutes')
    end
    from public.team_access a where a.cafe_id = p_cafe and a.user_id = p_user), true) $$;

/** من شبكة المحل؟ لصاحب الطلب الحالي فقط (عنوان الإنترنت من ترويسة الطلب) */
create or replace function private.team_net_ok(p_cafe uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when not coalesce((select d.net_lock from private.team_door d where d.cafe_id = p_cafe), false) then true
    when nullif(current_setting('request.headers', true), '') is null then true   -- قراءة داخلية، ليست من جهاز
    when not private.team_is_strict(p_cafe, p_user) then true
    when exists (select 1 from public.team_access a where a.cafe_id = p_cafe and a.user_id = p_user and a.override_until > now()) then true
    when coalesce((select cardinality(w.networks) from public.wifi_settings w where w.cafe_id = p_cafe), 0) = 0 then true
    else exists (select 1 from public.wifi_settings w, unnest(w.networks) n where w.cafe_id = p_cafe and private.client_ip() <<= n) end $$;

create or replace function private.member_role(p_cafe uuid) returns public.cafe_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.cafe_members m
   where m.cafe_id = p_cafe and m.user_id = auth.uid()
     and (m.role = 'owner' or (private.team_on_duty(p_cafe, m.user_id) and private.team_net_ok(p_cafe, m.user_id))) $$;

create or replace function private.has_module(p_cafe uuid, p_module text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.cafe_members m join public.subscriptions s on s.cafe_id = m.cafe_id
     where m.cafe_id = p_cafe and m.user_id = auth.uid() and s.modules ? p_module
       and private.sub_state(s.ends_at, s.trial) in ('active', 'grace')
       and (m.role = 'owner' or (private.team_on_duty(p_cafe, m.user_id) and private.team_net_ok(p_cafe, m.user_id))))
   and private.team_module_ok(p_cafe, p_module) $$;

create or replace function private.hall_kind(p_cafe uuid) returns text
language sql stable security definer set search_path = '' as $$
  select h.kind from public.hall_staff h
    left join public.employees e on e.id = h.employee_id
   where h.user_id = auth.uid() and h.cafe_id = p_cafe and h.active
     and (h.employee_id is null or (e.active and e.deleted_at is null))
     and private.team_on_duty(p_cafe, h.user_id) and private.team_net_ok(p_cafe, h.user_id) $$;

-- حالة الدوام للعرض: door = سبب الإغلاق (network أو off)، و close = يُغلق التطبيق عند نهاية الدوام
create or replace function private.team_duty(p_cafe uuid, p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'on', q.duty and q.net,
    'door', case when not q.duty then 'off' when not q.net then 'network' end,
    'close', private.team_closes(p_cafe, p_user), 'grace', (private.team_door_cfg(p_cafe)).grace_min,
    'enforce', coalesce(a.enforce_hours, false) or private.team_closes(p_cafe, p_user),
    'suspended', a.suspended_at is not null,
    'override_until', case when a.override_until > now() then a.override_until end,
    'schedule', coalesce(a.schedule, '{}'::jsonb),
    'clocked_in', (select t.in_at from public.team_attendance t where t.cafe_id = p_cafe and t.user_id = p_user and t.out_at is null),
    'shift', (select jsonb_build_object('s', w.s, 'e', w.e) from private.team_shifts(coalesce(a.schedule, '{}'::jsonb), now()) w where w.e > now() order by w.s limit 1))
  from (select private.team_on_duty(p_cafe, p_user) duty, private.team_net_ok(p_cafe, p_user) net) q
  left join public.team_access a on a.cafe_id = p_cafe and a.user_id = p_user $$;

-- ---------- النداء: «استلمت» يوقف التذكير، و«تمّ» ينهيه ----------
create or replace function public.call_seen(p_cafe uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare v_who text := private.calls_assert(p_cafe);
begin
  update public.table_calls set seen_at = now(), seen_by_name = coalesce(nullif(private.team_name(p_cafe, auth.uid()), ''), '')
   where id = p_id and cafe_id = p_cafe and seen_at is null and done_at is null
     and kind = any (case when v_who = 'staff' then private.call_kinds('staff') else private.hall_calls(p_cafe, auth.uid(), v_who) end);
  if found then
    begin perform realtime.send('{}'::jsonb, 'call', 'orders:' || p_cafe::text, false); exception when others then null; end;
  end if;
end $$;

-- ---------- التذكير ----------
create or replace function private.push_nag(p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb := private.push_build(p_kind, p_id); v_cafe uuid; v_users jsonb;
begin
  if v is null then return null; end if;
  v_cafe := (v ->> 'cafe')::uuid;
  if p_kind = 'call' then   -- عمال الصالة المعنيون، وإن لم يوجد أحد منهم فالكاشير
    if exists (select 1 from public.table_calls where id = p_id::bigint and seen_at is not null) then return null; end if;
    select to_jsonb(array_agg(x.u)) into v_users from jsonb_array_elements_text(v -> 'users') x(u) where exists (select 1 from public.hall_staff h where h.cafe_id = v_cafe and h.user_id = x.u::uuid and h.active);
    if v_users is null then select to_jsonb(array_agg(user_id)) into v_users from public.cafe_members where cafe_id = v_cafe and role = 'cashier'; end if;
  else
    select to_jsonb(array_agg(user_id)) into v_users from public.cafe_members where cafe_id = v_cafe and role in ('cashier', 'kitchen');
  end if;
  return v || jsonb_build_object('title', 'تذكير · ' || (v ->> 'title'), 'ttl', 120, 'users', coalesce(v_users, '[]'::jsonb));
end $$;

create or replace function private.push_message(p_kind text, p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when p_kind = 'report' then private.push_report(split_part(p_id, ':', 1)::uuid, split_part(p_id, ':', 2)::date)
    when p_kind = 'support' then private.push_support(p_id::uuid)
    when p_kind = 'team' then private.push_team(p_id)
    when p_kind = 'error' then private.push_error(p_id)
    when p_kind in ('call', 'order') and p_id like 'n:%' then private.push_nag(p_kind, substr(p_id, 3))
    else private.push_build(p_kind, p_id) end $$;

/** كل دقيقة: تنبيه قبل الدوام، وتذكير حتى الاستلام، وإنهاء دوام من أُغلق تطبيقه */
create or replace function private.team_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_id bigint;
begin
  delete from private.team_bio_challenges where created_at < now() - interval '1 hour';
  for r in select a.cafe_id, a.user_id, w.s from public.team_access a
      cross join lateral private.team_door_cfg(a.cafe_id) d cross join lateral private.team_shifts(a.schedule, now()) w
     where a.suspended_at is null and a.schedule <> '{}'::jsonb and d.remind and w.s > now() and w.s <= now() + make_interval(mins => d.remind_min)
       and not exists (select 1 from public.team_attendance t where t.cafe_id = a.cafe_id and t.user_id = a.user_id and t.out_at is null) loop
    v_id := null;
    insert into public.team_alerts (cafe_id, user_id, kind, shift_start) values (r.cafe_id, r.user_id, 'soon', r.s) on conflict do nothing returning id into v_id;
    if v_id is not null then perform private.push_fire('team', 'soon:' || v_id); end if;
  end loop;
  for r in update public.table_calls c set nag_n = c.nag_n + 1, nag_at = now()
       from (select k.id from public.table_calls k cross join lateral private.team_door_cfg(k.cafe_id) d
              where k.done_at is null and k.seen_at is null and k.created_at > now() - interval '1 hour' and d.nag and d.nag_calls and k.nag_n < d.nag_max
                and coalesce(k.nag_at, k.created_at) <= now() - make_interval(mins => d.nag_min) + interval '10 seconds') q
      where c.id = q.id returning c.id loop
    perform private.push_fire('call', 'n:' || r.id);
  end loop;
  for r in insert into private.team_nag_orders as g (order_id) select o.id from public.orders o cross join lateral private.team_door_cfg(o.cafe_id) d
        left join private.team_nag_orders p on p.order_id = o.id
       where o.status = 'new' and o.source = 'customer' and o.book_at is null and o.created_at > now() - interval '2 hours' and d.nag and d.nag_orders
         and coalesce(p.n, 0) < d.nag_max and coalesce(p.at, o.created_at) <= now() - make_interval(mins => d.nag_min) + interval '10 seconds'
      on conflict (order_id) do update set n = g.n + 1, at = now() returning g.order_id loop
    perform private.push_fire('order', 'n:' || r.order_id);
  end loop;
  delete from private.team_nag_orders where at < now() - interval '1 day';
  update public.team_attendance t set out_at = now()
   where t.out_at is null and now() > coalesce(t.shift_start, t.in_at) and private.team_closes(t.cafe_id, t.user_id) and not private.team_on_duty(t.cafe_id, t.user_id);
exception when others then raise log 'team_tick: %', sqlerrm;
end $$;

do $do$
declare v text; w text;   -- نعدّل الدوال الحية في موضع واحد لكل منها، ونتوقف إن لم نجد الموضع
begin
  -- تنبيه «قبل الدوام» انتقل إلى team_tick (كل دقيقة، وبالمدة التي يختارها المالك)
  v := pg_get_functiondef('private.team_late_scan()'::regprocedure);
  if v ~ '''soon''' then
    w := regexp_replace(v, '  for r in\s+select a\.cafe_id, a\.user_id, w\.s from public\.team_access a\s+cross join lateral private\.team_shifts\(a\.schedule, now\(\)\) w\s+where a\.suspended_at is null and a\.schedule <> ''\{\}''::jsonb\s+and w\.s between now\(\) \+ interval ''5 minutes''.*?end loop;\s+', '');
    if w = v or w !~ '''late''' then raise exception 'team_late_scan: لم يُعدَّل'; end if;
    execute w;
  end if;
  v := pg_get_functiondef('private.push_team(text)'::regprocedure);
  if v !~ 'joined' then
    w := replace(v, $x$'title', 'يبدأ دوامك بعد قليل'$x$, $x$'title', 'يبدأ دوامك بعد ' || greatest(1, ceil(extract(epoch from v_al.shift_start - now()) / 60))::int || ' دقيقة'$x$);
    if w = v then raise exception 'push_team: لم يُعدَّل'; end if;
    v := w;
    w := replace(v, $x$  if k = 'soon' then$x$, $x$  if k = 'joined' then
    v_cafe := split_part(p_id, ':', 2)::uuid; v_user := split_part(p_id, ':', 3)::uuid;
    select name into v_biz from public.cafes where id = v_cafe;
    select to_jsonb(array_agg(user_id)) into v_boss from public.cafe_members where cafe_id = v_cafe and role = 'owner';
    return jsonb_build_object('title', private.team_name(v_cafe, v_user) || ' فتح حسابه', 'body', v_biz || ' · بياناته في «الفريق ← الدخول والإشعارات»',
      'path', 'team', 'cafe', v_cafe, 'tag', 'team-join-' || v_user, 'ttl', 14400, 'users', v_boss);
  end if;
  if k = 'soon' then$x$);
    if w = v then raise exception 'push_team (2): لم يُعدَّل'; end if;
    execute w;
  end if;
  v := pg_get_functiondef('private.team_join_core(text,uuid)'::regprocedure);
  if v !~ 'joined' then
    w := replace(v, $x$  return jsonb_build_object('cafe_id', v.cafe_id, 'role', v.role);$x$, $x$  perform private.push_fire('team', 'joined:' || v.cafe_id || ':' || p_user);
  return jsonb_build_object('cafe_id', v.cafe_id, 'role', v.role);$x$);
    if w = v then raise exception 'team_join_core: لم يُعدَّل'; end if;
    execute w;
  end if;
  v := pg_get_functiondef('public.team_clock(uuid,boolean)'::regprocedure);
  if v !~ 'team_net_ok' then
    w := replace(v, '  if p_in then', $x$  if p_in and not private.team_net_ok(p_cafe, v_uid) then raise exception 'اتصل بشبكة المحل أولاً، ثم ابدأ دوامك'; end if;
  if p_in then$x$);
    if w = v then raise exception 'team_clock: لم يُعدَّل'; end if;
    execute w;
  end if;
  v := pg_get_functiondef('public.calls_list(uuid)'::regprocedure);
  if v !~ 'seen' then
    w := replace(v, $x$'by', c.done_by_name)$x$, $x$'by', c.done_by_name, 'seen', c.seen_at is not null, 'seen_by', c.seen_by_name)$x$);
    if w = v then raise exception 'calls_list: لم يُعدَّل'; end if;
    execute w;
  end if;
  v := pg_get_functiondef('public.team_service(text,jsonb)'::regprocedure);
  if v !~ 'team_pin_keep' then
    w := replace(v, $x$    return jsonb_build_object('user_id', v_p.user_id, 'email', (select$x$, $x$    perform private.team_pin_keep(v_p.user_id, v_pin, false);
    return jsonb_build_object('user_id', v_p.user_id, 'email', (select$x$);
    if w = v then raise exception 'team_service: لم يُعدَّل'; end if;
    v := w;
    w := replace(v, $x$    return jsonb_build_object('ok', true);$x$, $x$    perform private.team_pin_keep((p_args ->> 'user_id')::uuid, v_pin, true);
    return jsonb_build_object('ok', true);$x$);
    if w = v then raise exception 'team_service (2): لم يُعدَّل'; end if;
    execute w;
  end if;
  v := pg_get_functiondef('public.team_pin_change(text,text)'::regprocedure);
  if v !~ 'team_pin_keep' then
    w := replace(v, 'updated_at = now() where user_id = v.user_id;', $x$updated_at = now() where user_id = v.user_id;
  perform private.team_pin_keep(v.user_id, p_new, true);$x$);
    if w = v then raise exception 'team_pin_change: لم يُعدَّل'; end if;
    execute w;
  end if;
end $do$;

-- ---------- الرمز السري ----------
/** نسخة مشفّرة يراها المالك في لوحته. p_set = استبدال القديم */
create or replace function private.team_pin_keep(p_user uuid, p_pin text, p_set boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not p_set and exists (select 1 from private.team_pins where user_id = p_user) then return; end if;
  insert into private.team_pins (user_id, pin_enc) values (p_user, extensions.pgp_sym_encrypt(p_pin, (select key from private.team_secret where id = 1)))
  on conflict (user_id) do update set pin_enc = excluded.pin_enc, updated_at = now();
end $$;

/** فتح شاشة التطبيق بالرمز (الجلسة موجودة أصلاً) */
create or replace function public.team_pin_ok(p_pin text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v public.team_people; v_key text := 'uid:' || auth.uid(); v_ok boolean;
begin
  select * into v from public.team_people where user_id = auth.uid();
  if v.user_id is null then raise exception 'هذا الحساب ليس حساب موظف'; end if;
  if (select count(*) from public.team_attempts where ident = v_key and not ok and at > now() - interval '15 minutes') >= 6 then raise exception 'محاولات خاطئة كثيرة. انتظر ربع ساعة ثم حاول مجدداً'; end if;
  v_ok := coalesce(p_pin, '') ~ '^[0-9]{4,6}$' and v.pin_hash = extensions.crypt(p_pin, v.pin_hash);
  insert into public.team_attempts (ip, ident, ok) values ('', v_key, v_ok);
  if v_ok then perform private.team_pin_keep(v.user_id, p_pin, false); end if;
  return v_ok;
end $$;

-- ---------- شاشة الموظف: ما فرضه المالك، والراتب ----------
create or replace function public.team_my_rules(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); d private.team_door := private.team_door_cfg(p_cafe); v_role text; e public.employees; v_day date := private.payroll_today(); v_pay jsonb;
begin
  select role::text into v_role from public.cafe_members where cafe_id = p_cafe and user_id = u;
  if v_role is null then select kind into v_role from public.hall_staff where cafe_id = p_cafe and user_id = u and active; end if;
  if v_role is null then raise exception 'لست من فريق هذا المكان'; end if;
  if d.show_pay and v_role <> 'owner' then
    select * into e from public.employees where id = private.team_emp(p_cafe, u) and active and deleted_at is null and salary > 0;
    if e.id is not null then
      v_pay := (private.emp_state(e, v_day) - 'id' - 'name' - 'job' - 'active') || jsonb_build_object('today', v_day,
        'last', coalesce((select jsonb_agg(jsonb_build_object('kind', q.kind, 'amount', q.amount, 'at', q.paid_at, 'note', q.note) order by q.paid_at desc)
          from (select kind, amount, paid_at, note from public.salary_payments where employee_id = e.id and voided_at is null order by paid_at desc limit 5) q), '[]'::jsonb));
    end if;
  end if;
  return jsonb_build_object('bio', d.bio and exists (select 1 from public.team_people where user_id = u),
    'pin_lock', d.pin_lock and v_role <> 'owner' and exists (select 1 from public.team_people where user_id = u),
    'push_must', d.push_must and v_role <> 'owner', 'sound_must', d.sound_must and v_role <> 'owner',
    'remind_min', case when d.remind then d.remind_min end, 'show_pay', d.show_pay, 'pay', v_pay);
end $$;

-- ---------- لوحة المالك ----------
create or replace function private.team_owner(p_cafe uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = auth.uid() and role = 'owner') then raise exception 'هذه الإعدادات للمالك فقط'; end if;
end $$;

create or replace function public.team_door_info(p_cafe uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  perform private.team_owner(p_cafe);
  return jsonb_build_object(
    'settings', to_jsonb(private.team_door_cfg(p_cafe)) - 'cafe_id' - 'updated_at',
    'networks', coalesce((select cardinality(networks) from public.wifi_settings where cafe_id = p_cafe), 0),
    'my_net', exists (select 1 from public.wifi_settings w, unnest(w.networks) n where w.cafe_id = p_cafe and private.client_ip() <<= n),
    'people', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.user_id, 'name', private.team_name(p_cafe, u.user_id), 'role', u.role, 'phone', p.phone, 'email', p.email,
        'registered', p.created_at, 'strict', private.team_is_strict(p_cafe, u.user_id), 'door', case when a.suspended_at is not null then 'suspended' when not private.team_on_duty(p_cafe, u.user_id) then 'off' end,
        'pin', case when not q.elsewhere then extensions.pgp_sym_decrypt(k.pin_enc, (select key from private.team_secret where id = 1)) end, 'elsewhere', q.elsewhere,
        'bio', (select count(*) from private.team_bio b where b.user_id = u.user_id), 'push', exists (select 1 from public.push_devices x where x.user_id = u.user_id and x.off_at is null),
        'salary', (select jsonb_build_object('amount', e.salary, 'period', e.pay_period, 'day', e.pay_day) from public.employees e where e.id = private.team_emp(p_cafe, u.user_id) and e.salary > 0)) order by private.team_name(p_cafe, u.user_id))
      from (select m.user_id, m.role::text role from public.cafe_members m where m.cafe_id = p_cafe and m.role <> 'owner'
            union all select h.user_id, h.kind from public.hall_staff h left join public.employees e on e.id = h.employee_id where h.cafe_id = p_cafe and h.active and (h.employee_id is null or (e.active and e.deleted_at is null))) u
      left join public.team_people p on p.user_id = u.user_id left join private.team_pins k on k.user_id = u.user_id
      left join public.team_access a on a.cafe_id = p_cafe and a.user_id = u.user_id
      -- رمز العامل واحد لكل أماكن عمله: لا يُعرض إن كان يعمل في مكان لا يملكه هذا المالك
      cross join lateral (select exists (select 1 from public.pv_admins v where v.user_id = u.user_id)
        or exists (select 1 from (select cafe_id from public.cafe_members where user_id = u.user_id union select cafe_id from public.hall_staff where user_id = u.user_id and active) o
                    where not exists (select 1 from public.cafe_members mine where mine.cafe_id = o.cafe_id and mine.user_id = me and mine.role = 'owner')) elsewhere) q), '[]'::jsonb));
end $$;

create or replace function public.team_door_save(p_cafe uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b jsonb;
begin
  perform private.team_owner(p_cafe);
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'البيانات غير صالحة'; end if;
  if coalesce((p ->> 'net_lock')::boolean, false) and coalesce((select cardinality(networks) from public.wifi_settings where cafe_id = p_cafe), 0) = 0 then
    raise exception 'أضف شبكة المحل أولاً من «شبكة الواي فاي»، ثم فعّل القفل';
  end if;
  b := to_jsonb(private.team_door_cfg(p_cafe)) || (p - 'cafe_id' - 'updated_at');
  insert into private.team_door select (jsonb_populate_record(null::private.team_door, b || jsonb_build_object('updated_at', now()))).*
  on conflict (cafe_id) do update set net_lock = excluded.net_lock, close_end = excluded.close_end, grace_min = excluded.grace_min, remind = excluded.remind, remind_min = excluded.remind_min,
    bio = excluded.bio, pin_lock = excluded.pin_lock, nag = excluded.nag, nag_min = excluded.nag_min, nag_max = excluded.nag_max, nag_calls = excluded.nag_calls, nag_orders = excluded.nag_orders,
    push_must = excluded.push_must, sound_must = excluded.sound_must, show_pay = excluded.show_pay, updated_at = now();
  perform private.audit(p_cafe, 'team_door', 'الدخول والإشعارات', left(p::text, 200));
  return to_jsonb(private.team_door_cfg(p_cafe)) - 'cafe_id' - 'updated_at';
exception when check_violation or not_null_violation or invalid_text_representation then raise exception 'قيمة غير صالحة';
end $$;

create or replace function public.team_strict_set(p_cafe uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.team_owner(p_cafe);
  if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user and role <> 'owner') and not exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = p_user and active) then raise exception 'الموظف غير موجود'; end if;
  insert into public.team_access (cafe_id, user_id, strict) values (p_cafe, p_user, p_on) on conflict (cafe_id, user_id) do update set strict = excluded.strict, updated_at = now();
  perform private.audit(p_cafe, 'team_door', private.team_name(p_cafe, p_user), case when p_on then 'يخضع للقفل' else 'معفى من القفل' end);
end $$;

-- ---------- البصمة (لدالة team على الخادم فقط): يُحفظ المفتاح العام وحده ----------
create or replace function public.team_bio(p_action text, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid := nullif(p ->> 'user', '')::uuid; v_out jsonb;
begin
  if p_action = 'challenge' then
    insert into private.team_bio_challenges (challenge, user_id) values (p ->> 'challenge', v_user) returning to_jsonb(id) into v_out;
  elsif p_action = 'take' then   -- يُستعمل مرة واحدة خلال خمس دقائق
    with d as (delete from private.team_bio_challenges where id = (p ->> 'id')::uuid returning challenge, user_id, created_at)
    select jsonb_build_object('challenge', challenge, 'user_id', user_id) into v_out from d where created_at > now() - interval '5 minutes';
  elsif p_action = 'get' then
    select jsonb_build_object('id', b.id, 'kind', b.kind, 'public_key', b.public_key, 'counter', b.counter, 'email', u.email) into v_out
      from private.team_bio b join auth.users u on u.id = b.user_id join public.team_people t on t.user_id = b.user_id where b.id = p ->> 'id' and private.team_bio_allowed(b.user_id);
  elsif p_action = 'me' then
    select jsonb_build_object('name', name, 'ok', private.team_bio_allowed(user_id)) into v_out from public.team_people where user_id = v_user;
  elsif p_action = 'add' then
    if not private.team_bio_allowed(v_user) then raise exception 'أوقف المالك الدخول بالبصمة'; end if;
    insert into private.team_bio (id, user_id, kind, public_key, counter, device) values (p ->> 'id', v_user, p ->> 'kind', p ->> 'key', coalesce((p ->> 'counter')::bigint, 0), left(p ->> 'device', 80));
    delete from private.team_bio where user_id = v_user and id not in (select id from private.team_bio where user_id = v_user order by created_at desc limit 5);
  elsif p_action = 'used' then
    update private.team_bio set counter = (p ->> 'counter')::bigint, last_used = now() where id = p ->> 'id';
  else raise exception 'طلب غير معروف'; end if;
  return v_out;
end $$;

/** البصمة متاحة ما دام مكان واحد على الأقل من أماكن عمله يسمح بها */
create or replace function private.team_bio_allowed(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.team_people where user_id = p_user)
     and exists (select 1 from (select cafe_id from public.cafe_members where user_id = p_user union select cafe_id from public.hall_staff where user_id = p_user and active) o
                  where (private.team_door_cfg(o.cafe_id)).bio) $$;

select cron.schedule('pc-team-tick', '* * * * *', 'select private.team_tick()');

-- ---------- الصلاحيات على الدوال ----------
revoke all on function private.team_door_cfg(uuid), private.team_is_strict(uuid, uuid), private.team_closes(uuid, uuid), private.team_net_ok(uuid, uuid), private.push_nag(text, text), private.team_tick(),
  private.team_pin_keep(uuid, text, boolean), private.team_owner(uuid), private.team_bio_allowed(uuid) from public, anon, authenticated;
revoke all on function public.call_seen(uuid, bigint), public.team_pin_ok(text), public.team_my_rules(uuid), public.team_door_info(uuid), public.team_door_save(uuid, jsonb), public.team_strict_set(uuid, uuid, boolean), public.team_bio(text, jsonb) from public, anon, authenticated;
grant execute on function public.call_seen(uuid, bigint), public.team_pin_ok(text), public.team_my_rules(uuid), public.team_door_info(uuid), public.team_door_save(uuid, jsonb), public.team_strict_set(uuid, uuid, boolean) to authenticated;
grant execute on function public.team_bio(text, jsonb) to service_role;
