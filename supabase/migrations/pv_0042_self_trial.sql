-- =========================================================
-- pv_0042 — تجربة مجانية يبدؤها الزائر بنفسه من صفحة برايم كاش (طلب المالك 2026-12-11)
-- المدير يشغّلها ويحدد أيامها من اللوحة: primecash.trial = { on, days }.
-- الحساب تنشئه الدالة الطرفية trial-signup. كل تجربة تُسجَّل طلباً في pv_orders (trial = true) ليصل المدير إشعار ورقم للمتابعة.
-- الحدود: تجربة واحدة لكل رقم جوال، و3 في اليوم من الشبكة الواحدة، و40 في اليوم للكل.
-- =========================================================
alter table public.pv_orders add column if not exists trial boolean not null default false;
create table if not exists private.trial_ips (hash text not null, at timestamptz not null default now());   -- بصمة لا العنوان نفسه
create index if not exists trial_ips_at on private.trial_ips (hash, at desc);
alter table private.trial_ips enable row level security;
revoke all on private.trial_ips from public, anon, authenticated;

update public.pv_content set data = jsonb_set(data, '{primecash,trial}', '{"on": true, "days": 7}'::jsonb) where id = 1 and not (data -> 'primecash' ? 'trial');

create or replace function private.trial_ip_hash(p_ip text) returns text
language sql stable security definer set search_path to '' as $function$
  select encode(sha256(convert_to((select hook_secret from private.push_config where id = 1) || coalesce(nullif(btrim(p_ip), ''), 'none'), 'UTF8')), 'hex');
$function$;

/* هل يحق لهذا الزائر أن يبدأ تجربة؟ يعيد رسالة السبب، أو null */
create or replace function public.trial_refuse(p_phone text, p_ip text) returns text
language plpgsql stable security definer set search_path to '' as $function$
declare v_t jsonb := (select data #> '{primecash,trial}' from public.pv_content where id = 1); v_d text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 9);
begin
  if coalesce((v_t ->> 'on')::boolean, false) is not true then return 'التجربة المجانية متوقفة حالياً. أرسل طلب اشتراك وسنتواصل معك.'; end if;
  if char_length(v_d) < 9 then return 'اكتب رقم جوال صحيحاً (واتساب).'; end if;
  if exists (select 1 from public.pv_orders where trial and right(regexp_replace(phone, '\D', '', 'g'), 9) = v_d) then
    return 'بدأت تجربة بهذا الرقم من قبل. سجّل الدخول بحسابك، أو أرسل طلب اشتراك.';
  end if;
  if (select count(*) from private.trial_ips where hash = private.trial_ip_hash(p_ip) and at > now() - interval '1 day') >= 3
     or (select count(*) from public.pv_orders where trial and created_at > now() - interval '1 day') >= 40 then
    return 'وصلت تجارب كثيرة اليوم. حاول غداً، أو أرسل طلب اشتراك وسنتواصل معك.';
  end if;
  return null;
end;
$function$;

create or replace function public.trial_self(p_user uuid, p_name text, p_phone text, p_business text, p_kind text, p_ip text) returns jsonb
language plpgsql security definer set search_path to '' as $function$
declare v_pc jsonb; v_mods jsonb; v_days int; v_res jsonb; v_msg text; v_o public.pv_orders;
begin
  perform pg_advisory_xact_lock(hashtextextended('trial_self', 0));   -- طلبان معاً بالرقم نفسه: يُقبل الأول
  v_msg := public.trial_refuse(p_phone, p_ip);
  if v_msg is not null then raise exception '%', v_msg; end if;
  p_name := btrim(coalesce(p_name, '')); p_business := btrim(coalesce(p_business, '')); p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) not between 2 and 80 then raise exception 'اكتب اسمك.'; end if;
  if char_length(p_business) not between 2 and 80 then raise exception 'اكتب اسم نشاطك.'; end if;
  if char_length(p_phone) > 30 then raise exception 'اكتب رقم جوال صحيحاً (واتساب).'; end if;
  select data -> 'primecash' into v_pc from public.pv_content where id = 1;
  if coalesce((v_pc #>> array['kinds', p_kind])::boolean, false) is not true then raise exception 'نوع النشاط غير متاح حالياً.'; end if;
  select jsonb_object_agg(m ->> 'id', 1) into v_mods from jsonb_array_elements(coalesce(v_pc -> 'addons', '[]'::jsonb)) m where (m -> 'kinds') ? p_kind;
  v_days := least(30, greatest(1, coalesce((v_pc #>> '{trial,days}')::int, 7)));

  insert into public.pv_orders (name, phone, business, note, selection, items, setup, monthly, kind, trial)
  values (p_name, p_phone, p_business, '', v_mods, jsonb_build_array(jsonb_build_object('name', 'تجربة مجانية ' || v_days || case when v_days between 3 and 10 then ' أيام' else ' يوماً' end, 'qty', 1, 'setup', 0, 'monthly', 0)), 0, 0, p_kind, true)
  returning * into v_o;
  v_res := public.trial_provision(p_user, p_business, p_kind, v_mods, v_days * 1440, true);
  update public.subscriptions set order_id = v_o.id where cafe_id = (v_res ->> 'cafe_id')::uuid;
  insert into private.trial_ips (hash) values (private.trial_ip_hash(p_ip));
  return v_res;
end;
$function$;
revoke all on function private.trial_ip_hash(text), public.trial_refuse(text, text), public.trial_self(uuid, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.trial_refuse(text, text), public.trial_self(uuid, text, text, text, text, text) to service_role;

-- نص إشعار المدير
create or replace function private.push_lead(p_id bigint) returns jsonb
language sql stable security definer set search_path to '' as $function$
  select jsonb_build_object('title', case when o.trial then 'بدأت تجربة مجانية' when o.kind is null then 'طلب تصميم جديد' else 'طلب جديد لبرايم كاش' end,
    'body', concat_ws(' · ', nullif(o.business, ''), o.ref, case when not o.trial then '$' || o.monthly || ' شهرياً' end),
    'path', case when o.trial then 'primecash/trials' when o.kind is null then 'company/orders' else 'primecash/orders' end, 'tag', 'lead-' || o.id, 'ttl', 86400,
    'users', (select to_jsonb(array_agg(user_id)) from public.pv_admins))
    from public.pv_orders o where o.id = p_id;
$function$;
revoke all on function private.push_lead(bigint) from public, anon, authenticated;

create or replace function private.push_build(p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v_o public.orders; v_c public.table_calls; v_r public.approval_requests; v_name text; v_n bigint; v_users uuid[];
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
    return private.push_lead(p_id::bigint);
  end if;
  return null;
end;
$function$;
