-- =========================================================
-- pv_0041 — إشعارات الجوال (Web Push) تصل والتطبيق مغلق (طلب المالك 2026-12-11)
-- المسار: حدث في القاعدة ← مشغّل (trigger) ← pg_net ← الدالة الطرفية push-send ← جهاز الموظف المعني.
-- من يصله ماذا:
--   order    طلب جديد من صفحة الزبائن: المالك، المدير، الكاشير، المطبخ
--   call     نداء طاولة: المالك، المدير، الكاشير، وعامل الصالة حسب عمله
--   approval طلب موافقة: المالك والمدير. والقرار: للكاشير الذي طلب
--   lead     طلب جديد للشركة أو لبرايم كاش: مدير PrimeView (لوحة الإدارة)
-- الإشعار مساعد فقط: أي خطأ فيه لا يوقف الطلب أبداً. ولا يظهر فيه اسم الزبون ولا رقمه.
-- =========================================================
create extension if not exists pg_net;

-- مفاتيح VAPID وسرّ الاستدعاء الداخلي: تولّدها الدالة الطرفية أول مرة، ولا يقرؤها أحد من المتصفح
create table if not exists private.push_config (
  id int primary key default 1 check (id = 1),
  public_key text, private_jwk jsonb,
  hook_secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table private.push_config enable row level security;
revoke all on private.push_config from public, anon, authenticated;
insert into private.push_config (id) values (1) on conflict (id) do nothing;

create table if not exists public.push_devices (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  app text not null check (app in ('cash', 'admin')),
  endpoint text not null unique, p256dh text not null, auth text not null,
  kinds text[] not null default '{}',
  created_at timestamptz not null default now(), seen_at timestamptz not null default now(),
  off_at timestamptz, fails int not null default 0
);
create index if not exists push_devices_user on public.push_devices (user_id) where off_at is null;
alter table public.push_devices enable row level security;   -- لا سياسات: الوصول من الدوال فقط
revoke all on public.push_devices from anon, authenticated;

-- ---------- من المتصفح ----------
create or replace function public.push_on(p_app text, p_endpoint text, p_p256dh text, p_auth text, p_kinds text[]) returns void
language plpgsql security definer set search_path to '' as $function$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'يجب تسجيل الدخول'; end if;
  if p_app not in ('cash', 'admin') or p_app is null then raise exception 'بيانات غير صالحة'; end if;
  if p_app = 'admin' and not private.pv_is_admin() then raise exception 'هذه العملية لمدير PrimeView فقط'; end if;
  -- خوادم الإشعارات المعروفة فقط (لا يُرسل الخادم إلى عنوان يختاره المستخدم)
  if coalesce(p_endpoint, '') !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)/' or char_length(p_endpoint) > 1000 then
    raise exception 'هذا المتصفح غير مدعوم للإشعارات';
  end if;
  if coalesce(p_p256dh, '') !~ '^[A-Za-z0-9_-]{80,100}$' or coalesce(p_auth, '') !~ '^[A-Za-z0-9_-]{16,40}$' then raise exception 'بيانات غير صالحة'; end if;
  if not coalesce(p_kinds, '{}') <@ array['order', 'call', 'approval', 'report', 'lead'] then raise exception 'بيانات غير صالحة'; end if;
  if (select count(*) from public.push_devices where user_id = v_uid and off_at is null and endpoint <> p_endpoint) >= 10 then
    raise exception 'الإشعارات مفعّلة على 10 أجهزة. أوقفها على جهاز قديم أولاً';
  end if;
  insert into public.push_devices (user_id, app, endpoint, p256dh, auth, kinds) values (v_uid, p_app, p_endpoint, p_p256dh, p_auth, coalesce(p_kinds, '{}'))
  on conflict (endpoint) do update set user_id = v_uid, app = excluded.app, p256dh = excluded.p256dh, auth = excluded.auth, kinds = excluded.kinds,
    seen_at = now(), off_at = null, fails = 0;
end;
$function$;

create or replace function public.push_off(p_endpoint text) returns void
language sql security definer set search_path to '' as $function$
  update public.push_devices set off_at = now() where endpoint = p_endpoint and user_id = auth.uid() and off_at is null;
$function$;

/* ما المفعّل على هذا الجهاز لهذا المستخدم؟ null = غير مفعّل */
create or replace function public.push_state(p_endpoint text) returns text[]
language sql stable security definer set search_path to '' as $function$
  select kinds from public.push_devices where endpoint = p_endpoint and user_id = auth.uid() and off_at is null;
$function$;
revoke all on function public.push_on(text, text, text, text, text[]), public.push_off(text), public.push_state(text) from public, anon;
grant execute on function public.push_on(text, text, text, text, text[]), public.push_off(text), public.push_state(text) to authenticated;

-- ---------- المحتوى والمستلمون ----------
create or replace function private.push_place(p_cafe uuid, p_kind text, p_table int) returns text
language sql stable security definer set search_path to '' as $function$
  select case p_kind when 'table' then 'طاولة ' || p_table || coalesce(' — ' || nullif(private.table_name(p_cafe, p_table), ''), '')
                     when 'takeaway' then 'سفري' else 'كاونتر' end;
$function$;

/* رسالة الحدث وأصحابها. null = لا شيء يُرسل */
create or replace function private.push_build(p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v_o public.orders; v_c public.table_calls; v_r public.approval_requests; v_l public.pv_orders; v_name text; v_n bigint; v_users uuid[];
begin
  if p_kind = 'order' then
    select * into v_o from public.orders where id = p_id::bigint;
    if v_o.id is null or v_o.status <> 'new' then return null; end if;
    select name into v_name from public.cafes where id = v_o.cafe_id;
    select coalesce(sum(qty), 0) into v_n from public.order_lines where order_id = v_o.id;
    select array_agg(user_id) into v_users from public.cafe_members where cafe_id = v_o.cafe_id;
    return jsonb_build_object('title', 'طلب جديد: ' || private.push_place(v_o.cafe_id, v_o.kind, v_o.table_no),
      'body', v_name || ' · #' || v_o.no || ' · ' || case v_n when 1 then 'صنف واحد' when 2 then 'صنفان' else v_n || case when v_n <= 10 then ' أصناف' else ' صنفاً' end end || ' · ' || private.fmt_money(v_o.total),
      'path', 'orders', 'cafe', v_o.cafe_id, 'tag', 'order-' || v_o.id, 'ttl', 1800, 'users', to_jsonb(v_users));
  elsif p_kind = 'call' then
    select * into v_c from public.table_calls where id = p_id::bigint;
    if v_c.id is null or v_c.done_at is not null then return null; end if;
    select name into v_name from public.cafes where id = v_c.cafe_id;
    select array_agg(u) into v_users from (
      select user_id u from public.cafe_members where cafe_id = v_c.cafe_id and role <> 'kitchen'
      union select h.user_id from public.hall_staff h left join public.employees e on e.id = h.employee_id
       where h.cafe_id = v_c.cafe_id and h.active and v_c.kind = any (private.call_kinds(h.kind)) and (h.employee_id is null or (e.active and e.deleted_at is null))) x;
    return jsonb_build_object('title', private.push_place(v_c.cafe_id, 'table', v_c.table_no) || ': ' || case v_c.kind when 'bill' then 'طلب الحساب' when 'charcoal' then 'تغيير الفحم' else 'نداء الكرسون' end,
      'body', v_name, 'path', 'orders', 'cafe', v_c.cafe_id, 'tag', 'call-' || v_c.id, 'ttl', 300, 'users', to_jsonb(v_users));
  elsif p_kind = 'approval' then
    select * into v_r from public.approval_requests where id = p_id::bigint;
    if v_r.id is null or v_r.status not in ('pending', 'approved', 'rejected') then return null; end if;
    select name into v_name from public.cafes where id = v_r.cafe_id;
    if v_r.status = 'pending' then
      select array_agg(user_id) into v_users from public.cafe_members where cafe_id = v_r.cafe_id and role in ('owner', 'manager') and user_id <> v_r.requested_by;
      return jsonb_build_object('title', 'موافقة مطلوبة: ' || v_r.subject, 'body', left(v_name || ' · ' || v_r.requested_by_name || ': ' || v_r.summary || ' · السبب: ' || v_r.reason, 300),
        'path', 'approvals', 'cafe', v_r.cafe_id, 'tag', 'approval-' || v_r.id, 'ttl', 14400, 'users', to_jsonb(v_users));
    end if;
    return jsonb_build_object('title', case v_r.status when 'approved' then 'تمت الموافقة: ' else 'رُفض طلبك: ' end || v_r.subject, 'body', left(v_r.summary || coalesce(' · ' || nullif(v_r.decide_note, ''), ''), 300),
      'path', 'approvals', 'cafe', v_r.cafe_id, 'tag', 'approval-' || v_r.id, 'ttl', 3600, 'users', jsonb_build_array(v_r.requested_by));
  elsif p_kind = 'lead' then
    select * into v_l from public.pv_orders where id = p_id::bigint;
    if v_l.id is null then return null; end if;
    select array_agg(user_id) into v_users from public.pv_admins;
    return jsonb_build_object('title', case when v_l.kind is null then 'طلب تصميم جديد' else 'طلب جديد لبرايم كاش' end,
      'body', concat_ws(' · ', nullif(v_l.business, ''), v_l.ref, '$' || v_l.monthly || ' شهرياً'),
      'path', case when v_l.kind is null then 'company/orders' else 'primecash/orders' end, 'tag', 'lead-' || v_l.id, 'ttl', 86400, 'users', to_jsonb(v_users));
  end if;
  return null;
end;
$function$;

create or replace function private.push_targets(p_kind text, p_users jsonb) returns setof public.push_devices
language sql stable security definer set search_path to '' as $function$
  select d.* from public.push_devices d
   where d.off_at is null and p_kind = any (d.kinds) and d.app = case p_kind when 'lead' then 'admin' else 'cash' end
     and d.user_id in (select x::uuid from jsonb_array_elements_text(case when jsonb_typeof(p_users) = 'array' then p_users else '[]'::jsonb end) x where x is not null);
$function$;

/* يُستدعى من المشغّلات. لا يفعل شيئاً إن لم يكن لأحد المعنيين جهاز مفعّل */
create or replace function private.push_fire(p_kind text, p_id text) returns void
language plpgsql security definer set search_path to '' as $function$
declare v_job jsonb;
begin
  if not exists (select 1 from public.push_devices where off_at is null and p_kind = any (kinds)) then return; end if;
  v_job := private.push_build(p_kind, p_id);
  if v_job is null or not exists (select 1 from private.push_targets(p_kind, v_job -> 'users')) then return; end if;
  perform net.http_post(url := 'https://wsgpvqwapdpmpqsdjbks.supabase.co/functions/v1/push-send',
    body := jsonb_build_object('action', 'job', 'kind', p_kind, 'id', p_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', (select hook_secret from private.push_config where id = 1)),
    timeout_milliseconds := 15000);
exception when others then null;   -- الإشعار لا يوقف الطلب أبداً
end;
$function$;

create or replace function private.push_on_event() returns trigger
language plpgsql security definer set search_path to '' as $function$
begin
  perform private.push_fire(tg_argv[0], new.id::text);
  return null;
end;
$function$;
create or replace trigger push_order after insert on public.orders for each row when (new.source = 'customer') execute function private.push_on_event('order');
create or replace trigger push_call after insert on public.table_calls for each row execute function private.push_on_event('call');
create or replace trigger push_approval after insert on public.approval_requests for each row execute function private.push_on_event('approval');
create or replace trigger push_decision after update of status on public.approval_requests for each row when (old.status = 'pending' and new.status in ('approved', 'rejected')) execute function private.push_on_event('approval');
create or replace trigger push_lead after insert on public.pv_orders for each row execute function private.push_on_event('lead');

-- ---------- للخادم فقط (service_role) ----------
create or replace function public.push_keys(p_public text default null, p_private jsonb default null) returns jsonb
language plpgsql security definer set search_path to '' as $function$
begin
  if p_public is not null then update private.push_config set public_key = p_public, private_jwk = p_private where id = 1 and public_key is null; end if;
  return (select jsonb_build_object('public', public_key, 'private', private_jwk) from private.push_config where id = 1);
end;
$function$;

create or replace function public.push_job(p_secret text, p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v_job jsonb;
begin
  if p_secret is distinct from (select hook_secret from private.push_config where id = 1) then raise exception 'denied'; end if;
  v_job := private.push_build(p_kind, p_id);
  if v_job is null then return null; end if;
  return (v_job - 'users') || jsonb_build_object('devices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]'::jsonb) from private.push_targets(p_kind, v_job -> 'users')));
end;
$function$;

create or replace function public.push_device(p_user uuid, p_endpoint text) returns jsonb
language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('id', id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth, 'app', app) from public.push_devices where user_id = p_user and endpoint = p_endpoint and off_at is null;
$function$;

/* نتيجة الإرسال: الجهاز الذي ألغى الإشعارات أو فشل 8 مرات متتالية يُوقف */
create or replace function public.push_result(p_ok bigint[], p_gone bigint[], p_fail bigint[]) returns void
language sql security definer set search_path to '' as $function$
  update public.push_devices set
    fails = case when id = any (p_ok) then 0 when id = any (p_fail) then fails + 1 else fails end,
    seen_at = case when id = any (p_ok) then now() else seen_at end,
    off_at = case when id = any (p_gone) or (id = any (p_fail) and fails >= 7) then now() end
   where off_at is null and id = any (p_ok || p_gone || p_fail);
$function$;
revoke all on function public.push_keys(text, jsonb), public.push_job(text, text, text), public.push_device(uuid, text), public.push_result(bigint[], bigint[], bigint[]) from public, anon, authenticated;
grant execute on function public.push_keys(text, jsonb), public.push_job(text, text, text), public.push_device(uuid, text), public.push_result(bigint[], bigint[], bigint[]) to service_role;
revoke all on function private.push_place(uuid, text, int), private.push_build(text, text), private.push_targets(text, jsonb), private.push_fire(text, text), private.push_on_event() from public, anon, authenticated;
