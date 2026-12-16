-- pv_0080: إضافات الفريق
-- 1) تذكير الموظف قبل دوامه بربع ساعة (إشعار 'soon').
-- 2) لوحة الورديات: ورديات مسمّاة لكل نشاط + حفظ جداول عدة موظفين دفعة واحدة.
-- 3) ربط الحضور بالرواتب: ساعات العمل والتأخر لكل موظف، واقتراح خصم التأخير.
--    لا خصم تلقائياً أبداً: المالك يوافق على كل خصم أو يتجاوزه.

-- ---------- 1) التذكير قبل الدوام ----------
alter table public.team_alerts drop constraint if exists team_alerts_kind_check;
alter table public.team_alerts add constraint team_alerts_kind_check check (kind in ('late', 'soon'));

create or replace function private.team_late_scan()
returns void language plpgsql security definer set search_path to '' as $$
declare r record; v_id bigint;
begin
  -- تأخر: لم يبدأ دوامه بعد 10 دقائق ← للإدارة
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
  -- تذكير: يبدأ دوامه خلال ربع ساعة ← للموظف نفسه
  for r in
    select a.cafe_id, a.user_id, w.s from public.team_access a
      cross join lateral private.team_shifts(a.schedule, now()) w
     where a.suspended_at is null and a.schedule <> '{}'::jsonb
       and w.s between now() + interval '5 minutes' and now() + interval '16 minutes'
       and not exists (select 1 from public.team_attendance t where t.cafe_id = a.cafe_id and t.user_id = a.user_id and t.out_at is null)
  loop
    v_id := null;
    insert into public.team_alerts (cafe_id, user_id, kind, shift_start) values (r.cafe_id, r.user_id, 'soon', r.s)
    on conflict do nothing returning id into v_id;
    if v_id is not null then perform private.push_fire('team', 'soon:' || v_id); end if;
  end loop;
  delete from public.team_alerts where created_at < now() - interval '60 days';
end $$;

create or replace function private.push_team(p_id text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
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
  if k = 'soon' then
    select * into v_al from public.team_alerts where id = split_part(p_id, ':', 2)::bigint;
    if v_al.id is null then return null; end if;
    select name into v_biz from public.cafes where id = v_al.cafe_id;
    return jsonb_build_object('title', 'يبدأ دوامك بعد قليل',
      'body', v_biz || ' · موعدك ' || to_char(v_al.shift_start at time zone 'Asia/Damascus', 'HH24:MI') || '. لا تنس الضغط على «بدء الدوام».',
      'path', '', 'cafe', v_al.cafe_id, 'tag', 'team-soon', 'ttl', 1800, 'users', jsonb_build_array(v_al.user_id));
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

-- ---------- 2) لوحة الورديات ----------
create table if not exists public.team_shift_defs (
  id bigint generated always as identity primary key,
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  s text not null check (s ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  e text not null check (e ~ '^([01]\d|2[0-3]):[0-5]\d$'),
  pos int not null default 0
);
create index if not exists team_shift_defs_cafe on public.team_shift_defs (cafe_id, pos);
alter table public.team_shift_defs enable row level security;
revoke all on public.team_shift_defs from anon, authenticated;

create or replace function public.team_shift_defs(p_cafe uuid)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  perform private.team_admin(p_cafe);
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 's', s, 'e', e) order by pos, id) from public.team_shift_defs where cafe_id = p_cafe), '[]'::jsonb);
end $$;

/** حفظ قائمة الورديات كاملة: [{name, s, e}] */
create or replace function public.team_shift_defs_save(p_cafe uuid, p_defs jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare x jsonb; i int := 0;
begin
  perform private.team_admin(p_cafe);
  if jsonb_typeof(p_defs) is distinct from 'array' or jsonb_array_length(p_defs) > 12 then raise exception 'قائمة الورديات غير صالحة (12 وردية على الأكثر)'; end if;
  delete from public.team_shift_defs where cafe_id = p_cafe;
  for x in select * from jsonb_array_elements(p_defs) loop
    if btrim(coalesce(x->>'name', '')) = '' or coalesce(x->>'s', '') = coalesce(x->>'e', '') then raise exception 'لكل وردية اسم وبداية ونهاية مختلفتان'; end if;
    insert into public.team_shift_defs (cafe_id, name, s, e, pos) values (p_cafe, btrim(x->>'name'), x->>'s', x->>'e', i);
    i := i + 1;
  end loop;
  perform private.audit(p_cafe, 'team_shifts', 'الورديات', i || ' وردية');
  return public.team_shift_defs(p_cafe);
end $$;

/** حفظ جداول عدة موظفين دفعة واحدة: [{user_id, schedule}] (من لوحة الورديات أو نسخ جدول) */
create or replace function public.team_schedule_bulk(p_cafe uuid, p_items jsonb)
returns int language plpgsql security definer set search_path to '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe); x jsonb; v_user uuid; v_sched jsonb; v_role text; n int := 0;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 200 then raise exception 'البيانات غير صالحة'; end if;
  for x in select * from jsonb_array_elements(p_items) loop
    v_user := (x->>'user_id')::uuid; v_sched := coalesce(x->'schedule', '{}'::jsonb);
    select role::text into v_role from public.cafe_members where cafe_id = p_cafe and user_id = v_user;
    if v_role is null and exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = v_user and active) then v_role := 'hall'; end if;
    if v_role is null then raise exception 'أحد الموظفين غير موجود'; end if;
    if v_role = 'owner' then raise exception 'لا جدول دوام للمالك'; end if;
    if v_role = 'manager' and v_me <> 'owner' then raise exception 'جداول المديرين للمالك فقط'; end if;
    if not private.team_schedule_ok(v_sched) then raise exception 'جدول دوام غير صالح لـ %', private.team_name(p_cafe, v_user); end if;
    insert into public.team_access (cafe_id, user_id, schedule) values (p_cafe, v_user, v_sched)
    on conflict (cafe_id, user_id) do update set schedule = excluded.schedule,
      -- جدول فارغ لا يُقفل عليه
      enforce_hours = case when excluded.schedule = '{}'::jsonb then false else public.team_access.enforce_hours end, updated_at = now();
    n := n + 1;
  end loop;
  perform private.audit(p_cafe, 'team_schedule', 'جداول الدوام', n || ' موظف');
  return n;
end $$;

-- ---------- 3) الحضور والرواتب ----------
/** موظف الرواتب المرتبط بحساب الفريق: بالربط المباشر، أو برمز الصالة القديم */
create or replace function private.team_emp(p_cafe uuid, p_user uuid)
returns bigint language sql stable security definer set search_path to '' as $$
  select coalesce(
    (select id from public.employees where cafe_id = p_cafe and member_user_id = p_user and deleted_at is null limit 1),
    (select e.id from public.pin_accounts a join public.employees e on e.id = a.employee_id and e.deleted_at is null where a.cafe_id = p_cafe and a.user_id = p_user limit 1));
$$;

create table if not exists public.team_late_decisions (
  att_id bigint primary key references public.team_attendance(id) on delete cascade,
  cafe_id uuid not null references public.cafes(id) on delete cascade,
  action text not null check (action in ('deduct', 'excuse')),
  amount bigint,
  employee_id bigint,
  decided_by uuid,
  decided_by_name text,
  decided_at timestamptz not null default now()
);
alter table public.team_late_decisions enable row level security;
revoke all on public.team_late_decisions from anon, authenticated;

/** ملخص الحضور لفترة الرواتب، والتأخيرات (10 دقائق فأكثر) مع خصم مقترح — للمالك */
create or replace function public.team_payroll(p_cafe uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_role public.cafe_role := private.acc_assert(p_cafe);
begin
  if v_role <> 'owner' then raise exception 'للمالك فقط'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 92 then raise exception 'الفترة غير صالحة'; end if;
  return jsonb_build_object(
    'people', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', q.user_id, 'name', private.team_name(p_cafe, q.user_id), 'employee_id', private.team_emp(p_cafe, q.user_id),
        'days', q.days, 'minutes', q.minutes, 'late_count', q.late_count, 'late_min', q.late_min) order by q.minutes desc)
      from (select t.user_id, count(distinct (t.in_at at time zone 'Asia/Damascus')::date) days,
                   sum(extract(epoch from (coalesce(t.out_at, now()) - t.in_at)) / 60)::int minutes,
                   count(*) filter (where t.late_min >= 10) late_count, coalesce(sum(t.late_min) filter (where t.late_min >= 10), 0) late_min
              from public.team_attendance t
             where t.cafe_id = p_cafe and (t.in_at at time zone 'Asia/Damascus')::date between p_from and p_to
             group by t.user_id) q), '[]'::jsonb),
    'late', coalesce((
      select jsonb_agg(jsonb_build_object('att_id', t.id, 'user_id', t.user_id, 'name', private.team_name(p_cafe, t.user_id),
        'in_at', t.in_at, 'shift_start', t.shift_start, 'late_min', t.late_min,
        'employee_id', e.id, 'employee', e.name,
        'suggested', case when e.id is null or e.salary = 0 then null else
          round((case e.pay_period when 'daily' then e.salary when 'weekly' then e.salary / 6.0 else e.salary / 26.0 end)
                * t.late_min / greatest(coalesce((
                    select extract(epoch from (w.e - w.s)) / 60 from public.team_access a
                      cross join lateral private.team_shifts(a.schedule, t.shift_start) w
                     where a.cafe_id = p_cafe and a.user_id = t.user_id and w.s = t.shift_start limit 1), 480), 60))::bigint end,
        'decision', d.action, 'amount', d.amount, 'decided_by', d.decided_by_name, 'decided_at', d.decided_at)
        order by d.action nulls first, t.in_at desc)
      from public.team_attendance t
      left join public.employees e on e.id = private.team_emp(p_cafe, t.user_id)
      left join public.team_late_decisions d on d.att_id = t.id
     where t.cafe_id = p_cafe and t.late_min >= 10 and (t.in_at at time zone 'Asia/Damascus')::date between p_from and p_to), '[]'::jsonb));
end $$;

/** قرار المالك في تأخير: خصم بمبلغ يحدده (يُسجَّل «خصم» في الرواتب)، أو تجاوز، أو إلغاء التجاوز */
create or replace function public.team_late_decide(p_cafe uuid, p_att bigint, p_action text, p_amount bigint default null, p_ref text default null)
returns void language plpgsql security definer set search_path to '' as $$
declare v_role public.cafe_role := private.acc_assert(p_cafe); v_t public.team_attendance; v_emp bigint; v_d public.team_late_decisions;
begin
  if v_role <> 'owner' then raise exception 'قرار الخصم للمالك فقط'; end if;
  select * into v_t from public.team_attendance where id = p_att and cafe_id = p_cafe;
  if v_t.id is null or v_t.late_min < 10 then raise exception 'سجل التأخير غير موجود'; end if;
  select * into v_d from public.team_late_decisions where att_id = p_att for update;
  if p_action = 'reset' then
    if v_d.action = 'deduct' then raise exception 'لإلغاء الخصم ألغِ دفعته من «الرواتب»'; end if;
    delete from public.team_late_decisions where att_id = p_att;
    return;
  end if;
  if v_d.att_id is not null then raise exception 'سبق اتخاذ قرار في هذا التأخير'; end if;
  if p_action = 'excuse' then
    insert into public.team_late_decisions (att_id, cafe_id, action, decided_by, decided_by_name) values (p_att, p_cafe, 'excuse', auth.uid(), coalesce(private.my_name(p_cafe), ''));
    perform private.audit(p_cafe, 'تجاوز تأخير', private.team_name(p_cafe, v_t.user_id), v_t.late_min || ' دقيقة');
    return;
  end if;
  if p_action <> 'deduct' then raise exception 'قرار غير معروف'; end if;
  v_emp := private.team_emp(p_cafe, v_t.user_id);
  if v_emp is null then raise exception 'اربط الموظف بحسابه في «الرواتب» أولاً (تعديل الموظف ← حساب الدخول)'; end if;
  perform public.pay_employee(p_ref, p_cafe, v_emp, 'deduction', p_amount, false,
    format('تأخير %s دقيقة يوم %s', v_t.late_min, to_char(v_t.in_at at time zone 'Asia/Damascus', 'YYYY-MM-DD')),
    (v_t.in_at at time zone 'Asia/Damascus')::date);
  insert into public.team_late_decisions (att_id, cafe_id, action, amount, employee_id, decided_by, decided_by_name)
  values (p_att, p_cafe, 'deduct', p_amount, v_emp, auth.uid(), coalesce(private.my_name(p_cafe), ''));
end $$;

-- الرواتب: يمكن ربط موظف الرواتب بحساب عامل صالة من الفريق أيضاً
create or replace function public.emp_save(p_cafe uuid, p_id bigint, p_emp jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  v_role   public.cafe_role := private.acc_assert(p_cafe);
  v_e      public.employees;
  v_name   text := btrim(coalesce(p_emp->>'name', ''));
  v_period text := coalesce(p_emp->>'pay_period', 'monthly');
  v_day    integer;
  v_salary bigint;
  v_member uuid := nullif(p_emp->>'member_user_id', '')::uuid;
  v_hired  date := nullif(p_emp->>'hired_at', '')::date;
begin
  if v_role <> 'owner' then raise exception 'إدارة الموظفين والرواتب للمالك فقط'; end if;
  if jsonb_typeof(p_emp) is distinct from 'object' then raise exception 'بيانات الموظف غير صالحة'; end if;
  if char_length(v_name) not between 1 and 60 then raise exception 'اكتب اسم الموظف'; end if;
  if v_period not in ('daily', 'weekly', 'monthly') then raise exception 'فترة القبض غير صالحة'; end if;
  begin
    v_salary := (p_emp->>'salary')::bigint;
    v_day := coalesce((p_emp->>'pay_day')::integer, 1);
  exception when others then raise exception 'الأجر أو يوم القبض غير صالح';
  end;
  if v_salary is null or v_salary not between 0 and 1000000000000 then raise exception 'اكتب الأجر'; end if;
  if v_period = 'daily' then v_day := 1; end if;
  if (v_period = 'weekly' and v_day not between 1 and 7) or v_day not between 1 and 31 then raise exception 'يوم القبض غير صالح'; end if;
  if char_length(btrim(coalesce(p_emp->>'job', ''))) > 40 or char_length(btrim(coalesce(p_emp->>'phone', ''))) > 20
     or char_length(btrim(coalesce(p_emp->>'shift_hours', ''))) > 60 or char_length(btrim(coalesce(p_emp->>'note', ''))) > 200 then
    raise exception 'أحد الحقول أطول من اللازم';
  end if;
  if v_hired is not null and (v_hired > private.payroll_today() + 31 or v_hired < date '1990-01-01') then raise exception 'تاريخ بدء العمل غير صالح'; end if;
  if v_member is not null then
    if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = v_member)
       and not exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = v_member and active) then raise exception 'حساب الدخول ليس من فريق العمل هنا'; end if;
    if exists (select 1 from public.employees where cafe_id = p_cafe and member_user_id = v_member and deleted_at is null and id is distinct from p_id) then
      raise exception 'حساب الدخول هذا مربوط بموظف آخر';
    end if;
  end if;

  if p_id is null then
    insert into public.employees (cafe_id, name, job, phone, shift_hours, salary, pay_period, pay_day, hired_at, note, member_user_id)
    values (p_cafe, v_name, btrim(coalesce(p_emp->>'job', '')), btrim(coalesce(p_emp->>'phone', '')), btrim(coalesce(p_emp->>'shift_hours', '')),
            v_salary, v_period, v_day, v_hired, btrim(coalesce(p_emp->>'note', '')), v_member)
    returning * into v_e;
    perform private.audit(p_cafe, 'إضافة موظف للرواتب', v_name, format('%s · %s %s', nullif(v_e.job, ''), private.fmt_money(v_salary),
      case v_period when 'daily' then 'يومياً' when 'weekly' then 'أسبوعياً' else 'شهرياً' end));
  else
    select * into v_e from public.employees where id = p_id and cafe_id = p_cafe and deleted_at is null for update;
    if v_e.id is null then raise exception 'الموظف غير موجود'; end if;
    if v_e.salary <> v_salary or v_e.pay_period <> v_period then
      perform private.audit(p_cafe, 'تعديل أجر', v_name, format('%s ← %s', private.fmt_money(v_e.salary), private.fmt_money(v_salary)));
    end if;
    update public.employees set name = v_name, job = btrim(coalesce(p_emp->>'job', '')), phone = btrim(coalesce(p_emp->>'phone', '')),
      shift_hours = btrim(coalesce(p_emp->>'shift_hours', '')), salary = v_salary, pay_period = v_period, pay_day = v_day,
      hired_at = v_hired, note = btrim(coalesce(p_emp->>'note', '')), member_user_id = v_member,
      active = coalesce((p_emp->>'active')::boolean, active), updated_at = now()
     where id = v_e.id returning * into v_e;
  end if;
  return private.emp_state(v_e, private.payroll_today());
end;
$function$;

create or replace function public.payroll(p_cafe uuid, p_month text default null)
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  v_role  public.cafe_role := private.acc_assert(p_cafe);
  v_today date := private.payroll_today();
  v_m     date;
  v_ref   date;
  v_owner boolean;
begin
  v_owner := v_role = 'owner';
  if coalesce(p_month, '') = '' then v_m := date_trunc('month', v_today)::date;
  elsif p_month ~ '^\d{4}-(0[1-9]|1[0-2])$' then v_m := (p_month || '-01')::date;
  else raise exception 'الشهر غير صالح'; end if;
  if not v_owner and v_m <> date_trunc('month', v_today)::date then raise exception 'الأشهر السابقة للمالك فقط'; end if;
  v_ref := case when v_m = date_trunc('month', v_today)::date then v_today else (v_m + interval '1 month' - interval '1 day')::date end;
  return jsonb_build_object(
    'role', v_role, 'today', v_today, 'month', to_char(v_m, 'YYYY-MM'), 'ref', v_ref,
    'shift_open', (private.open_shift(p_cafe)).id is not null,
    'employees', coalesce((select jsonb_agg(private.emp_state(e, v_ref) || case when v_owner then jsonb_build_object(
          'phone', e.phone, 'shift_hours', e.shift_hours, 'hired_at', e.hired_at, 'note', e.note,
          'member_user_id', e.member_user_id,
          'member_name', case when e.member_user_id is not null then private.team_name(p_cafe, e.member_user_id) end,
          'created_at', e.created_at) else '{}'::jsonb end
        order by e.active desc, e.name)
      from public.employees e where e.cafe_id = p_cafe and e.deleted_at is null and (v_owner or e.active)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'employee_id', p.employee_id, 'name', e.name,
          'kind', p.kind, 'amount', p.amount, 'from_drawer', p.from_drawer, 'note', p.note, 'period_start', p.period_start,
          'paid_at', p.paid_at, 'by', p.paid_by_name, 'voided_at', p.voided_at, 'void_reason', p.void_reason) order by p.paid_at desc)
      from public.salary_payments p join public.employees e on e.id = p.employee_id
     where p.cafe_id = p_cafe and (p.paid_at at time zone 'Asia/Damascus')::date between v_m and (v_m + interval '1 month' - interval '1 day')::date
       and (v_owner or p.paid_by = auth.uid())), '[]'::jsonb),
    'members', case when v_owner then coalesce((select jsonb_agg(x order by x->>'role', x->>'name') from (
        select jsonb_build_object('user_id', m.user_id, 'role', m.role, 'name', coalesce(nullif(private.team_name(p_cafe, m.user_id), 'موظف'), split_part(u.email, '@', 1))) x
          from public.cafe_members m join auth.users u on u.id = m.user_id where m.cafe_id = p_cafe
        union all
        select jsonb_build_object('user_id', h.user_id, 'role', 'hall', 'name', private.team_name(p_cafe, h.user_id))
          from public.hall_staff h where h.cafe_id = p_cafe and h.active
           and not exists (select 1 from public.cafe_members m where m.cafe_id = p_cafe and m.user_id = h.user_id)) s), '[]'::jsonb) else '[]'::jsonb end);
end;
$function$;

revoke all on function public.team_shift_defs(uuid), public.team_shift_defs_save(uuid, jsonb), public.team_schedule_bulk(uuid, jsonb),
  public.team_payroll(uuid, date, date), public.team_late_decide(uuid, bigint, text, bigint, text) from public, anon;
grant execute on function public.team_shift_defs(uuid), public.team_shift_defs_save(uuid, jsonb), public.team_schedule_bulk(uuid, jsonb),
  public.team_payroll(uuid, date, date), public.team_late_decide(uuid, bigint, text, bigint, text) to authenticated;
revoke all on function private.team_emp(uuid, uuid) from public, anon, authenticated;
