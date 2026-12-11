-- =========================================================
-- pv_0043 — التقرير اليومي على جوال المالك والمدير (طلب المالك 2026-12-11)
-- كل ساعة يفحص cron من اختار هذه الساعة (بتوقيت دمشق)، ويرسل إشعاراً واحداً: المبيعات والصافي وفرق الصندوق.
-- صاحب عدة فروع يصله إشعار واحد فيه المجموع وسطر لكل فرع. ومن اختار ساعة بعد منتصف الليل (0 إلى 5) يصله تقرير اليوم المنتهي.
-- يوم بلا أي حركة لا يُرسل عنه شيء.
-- =========================================================
create table if not exists public.report_prefs (
  user_id uuid primary key references auth.users (id) on delete cascade,
  hour int not null default 23 check (hour between 0 and 23),
  last_day date, test_at timestamptz
);
alter table public.report_prefs enable row level security;
revoke all on public.report_prefs from anon, authenticated;

/* أرقام نشاط واحد في يوم. الصندوق: الورديات التي أُغلقت من 6 صباحاً إلى 6 صباح اليوم التالي */
create or replace function private.report_day(p_cafe uuid, p_day date) returns jsonb
language sql stable security definer set search_path to '' as $function$
  with o as (select * from public.orders where cafe_id = p_cafe and day = p_day),
       paid as (select * from o where paid_at is not null and status <> 'cancelled'),
       w as (select (p_day + time '06:00') at time zone 'Asia/Damascus' a, (p_day + 1 + time '06:00') at time zone 'Asia/Damascus' b),
       d as (select (p_day::timestamp) at time zone 'Asia/Damascus' a, ((p_day + 1)::timestamp) at time zone 'Asia/Damascus' b),
       sh as (select s.* from public.shifts s, w where s.cafe_id = p_cafe and s.closed_at >= w.a and s.closed_at < w.b)
  select jsonb_build_object(
    'sales', (select coalesce(sum(total), 0) from paid),
    'orders', (select count(*) from o where status <> 'cancelled'),
    'unpaid', (select count(*) from o where paid_at is null and status <> 'cancelled'),
    'unpaid_total', (select coalesce(sum(total), 0) from o where paid_at is null and status <> 'cancelled'),
    'expenses', (select coalesce(sum(amount), 0) from public.expenses where cafe_id = p_cafe and day = p_day),
    'fees', (select coalesce(sum(f.amount), 0) from public.pc_fee_payments f, d where f.cafe_id = p_cafe and f.voided_at is null and f.at >= d.a and f.at < d.b),
    'shifts', (select count(*) from sh), 'diff', (select coalesce(sum(counted_cash - expected_cash), 0) from sh),
    'open', exists (select 1 from public.shifts where cafe_id = p_cafe and closed_at is null),
    'top', (select l.name from paid join public.order_lines l on l.order_id = paid.id group by l.name order by sum(l.qty) desc, sum(l.qty::bigint * l.price) desc limit 1));
$function$;

/* رسالة التقرير لمستخدم: كل الأنشطة التي يملكها أو يديرها وفيها المحاسبة والاشتراك سارٍ */
create or replace function private.push_report(p_user uuid, p_day date) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare r record; v_n int := 0; v_total bigint := 0; v_exp bigint := 0; v_lines text[] := '{}'; v_one jsonb; v_id uuid; v_any boolean := false; v_in bigint; v_label text;
begin
  for r in select c.id, c.name, c.branch_label, c.kind, private.report_day(c.id, p_day) d
      from public.cafe_members m join public.cafes c on c.id = m.cafe_id join public.subscriptions s on s.cafe_id = c.id
     where m.user_id = p_user and m.role in ('owner', 'manager') and s.modules ? 'accounting' and private.sub_state(s.ends_at, s.trial) in ('active', 'grace')
     order by c.parent_id nulls first, c.created_at loop
    v_in := (r.d ->> 'sales')::bigint + (r.d ->> 'fees')::bigint;
    v_n := v_n + 1; v_total := v_total + v_in; v_exp := v_exp + (r.d ->> 'expenses')::bigint; v_one := r.d; v_id := r.id;
    if (r.d ->> 'orders')::int > 0 or v_in > 0 or (r.d ->> 'expenses')::bigint > 0 or (r.d ->> 'shifts')::int > 0 then v_any := true; end if;
    v_label := case when (r.d ->> 'diff')::bigint < 0 then ' · نقص الصندوق ' || private.fmt_money(-(r.d ->> 'diff')::bigint)
                    when (r.d ->> 'diff')::bigint > 0 then ' · زيادة الصندوق ' || private.fmt_money((r.d ->> 'diff')::bigint) else '' end;
    v_lines := array_append(v_lines, coalesce(r.branch_label, r.name) || ': ' || private.fmt_money(v_in) || v_label);
  end loop;
  if v_n = 0 or not v_any then return null; end if;
  if v_n > 1 then
    return jsonb_build_object('title', 'تقرير اليوم، كل الفروع: ' || private.fmt_money(v_total),
      'body', left('الصافي ' || private.fmt_money(v_total - v_exp) || E'\n' || array_to_string(v_lines, E'\n'), 600),
      'path', '', 'tag', 'report-' || p_day, 'ttl', 43200, 'users', jsonb_build_array(p_user));
  end if;
  return jsonb_build_object('title', 'تقرير اليوم: ' || private.fmt_money(v_total),
    'body', array_to_string(array_remove(array[
      'المصاريف ' || private.fmt_money(v_exp) || ' · الصافي ' || private.fmt_money(v_total - v_exp),
      case when (v_one ->> 'orders')::int > 0 then 'العمليات ' || (v_one ->> 'orders') || case when (v_one ->> 'unpaid')::int > 0 then ' · لم يُقبض ' || private.fmt_money((v_one ->> 'unpaid_total')::bigint) else '' end end,
      nullif(concat_ws(' · ', case when (v_one ->> 'diff')::bigint < 0 then 'نقص في الصندوق ' || private.fmt_money(-(v_one ->> 'diff')::bigint)
           when (v_one ->> 'diff')::bigint > 0 then 'زيادة في الصندوق ' || private.fmt_money((v_one ->> 'diff')::bigint)
           when (v_one ->> 'shifts')::int > 0 then 'الصندوق مطابق' end,
        case when (v_one ->> 'open')::boolean then 'توجد وردية مفتوحة' end), ''),
      case when v_one ->> 'top' is not null then 'الأكثر مبيعاً: ' || (v_one ->> 'top') end], null), E'\n'),
    'path', 'reports?day=' || p_day, 'cafe', v_id, 'tag', 'report-' || p_day, 'ttl', 43200, 'users', jsonb_build_array(p_user));
end;
$function$;

/* مدخل واحد لكل الأنواع: التقرير معرّفه «المستخدم:اليوم»، والبقية في push_build */
create or replace function private.push_message(p_kind text, p_id text) returns jsonb
language sql stable security definer set search_path to '' as $function$
  select case p_kind when 'report' then private.push_report(split_part(p_id, ':', 1)::uuid, split_part(p_id, ':', 2)::date) else private.push_build(p_kind, p_id) end;
$function$;
revoke all on function private.push_message(text, text) from public, anon, authenticated;

create or replace function private.push_fire(p_kind text, p_id text) returns void
language plpgsql security definer set search_path to '' as $function$
declare v_job jsonb;
begin
  if not exists (select 1 from public.push_devices where off_at is null and p_kind = any (kinds)) then return; end if;
  v_job := private.push_message(p_kind, p_id);
  if v_job is null or not exists (select 1 from private.push_targets(p_kind, v_job -> 'users')) then return; end if;
  perform net.http_post(url := 'https://wsgpvqwapdpmpqsdjbks.supabase.co/functions/v1/push-send',
    body := jsonb_build_object('action', 'job', 'kind', p_kind, 'id', p_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', (select hook_secret from private.push_config where id = 1)),
    timeout_milliseconds := 15000);
exception when others then null;   -- الإشعار لا يوقف العمل أبداً
end;
$function$;

create or replace function public.push_job(p_secret text, p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path to '' as $function$
declare v_job jsonb;
begin
  if p_secret is distinct from (select hook_secret from private.push_config where id = 1) then raise exception 'denied'; end if;
  v_job := private.push_message(p_kind, p_id);
  if v_job is null then return null; end if;
  return (v_job - 'users') || jsonb_build_object('devices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'endpoint', endpoint, 'p256dh', p256dh, 'auth', auth)), '[]'::jsonb) from private.push_targets(p_kind, v_job -> 'users')));
end;
$function$;

/* كل ساعة: من حان موعده */
create or replace function private.report_tick() returns void
language plpgsql security definer set search_path to '' as $function$
declare v_now timestamp := now() at time zone 'Asia/Damascus'; v_h int := extract(hour from v_now); v_day date := v_now::date - case when v_h < 6 then 1 else 0 end; u uuid;
begin
  for u in select p.user_id from public.report_prefs p where p.hour = v_h and p.last_day is distinct from v_day
      and exists (select 1 from public.push_devices d where d.user_id = p.user_id and d.off_at is null and 'report' = any (d.kinds)) loop
    update public.report_prefs set last_day = v_day where user_id = u;
    perform private.push_fire('report', u || ':' || v_day);
  end loop;
end;
$function$;
revoke all on function private.report_day(uuid, date), private.push_report(uuid, date), private.report_tick() from public, anon, authenticated;

/* ساعة التقرير لصاحب الحساب: p_hour = null يقرأ فقط */
create or replace function public.report_hour(p_hour int default null) returns int
language plpgsql security definer set search_path to '' as $function$
declare v int;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول'; end if;
  if p_hour is not null and p_hour not between 0 and 23 then raise exception 'الساعة غير صالحة'; end if;
  insert into public.report_prefs (user_id, hour) values (auth.uid(), coalesce(p_hour, 23))
  on conflict (user_id) do update set hour = coalesce(p_hour, public.report_prefs.hour) returning hour into v;
  return v;
end;
$function$;

/* «أرسل تقرير اليوم الآن»: مرة كل دقيقة. يعيد false إن لم تكن في اليوم أي حركة */
create or replace function public.report_now() returns boolean
language plpgsql security definer set search_path to '' as $function$
declare v_now timestamp := now() at time zone 'Asia/Damascus'; v_day date := v_now::date - case when extract(hour from v_now) < 6 then 1 else 0 end; v_at timestamptz;
begin
  if auth.uid() is null then raise exception 'يجب تسجيل الدخول'; end if;
  select test_at into v_at from public.report_prefs where user_id = auth.uid();
  if v_at > now() - interval '1 minute' then raise exception 'أُرسل التقرير قبل قليل. انتظر دقيقة.'; end if;
  if private.push_report(auth.uid(), v_day) is null then return false; end if;
  insert into public.report_prefs (user_id, test_at) values (auth.uid(), now()) on conflict (user_id) do update set test_at = now();
  perform private.push_fire('report', auth.uid() || ':' || v_day);
  return true;
end;
$function$;
revoke all on function public.report_hour(int), public.report_now() from public, anon;
grant execute on function public.report_hour(int), public.report_now() to authenticated;

select cron.schedule('pc-daily-report', '0 * * * *', 'select private.report_tick()');
