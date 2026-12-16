-- pv_0083: فترة سماح في خصم التأخير — أول 15 دقيقة لا تُحسب.
-- إذا تجاوز التأخير 15 دقيقة يُقترح الخصم على كامل التأخير من موعد بداية الدوام (مثلاً 20 دقيقة ← خصم 20 دقيقة).
-- لا خصم تلقائياً: المالك يوافق على كل خصم أو يتجاوزه (في «الرواتب» وعند تسجيل دفعة الراتب).
/** ملخص الحضور لفترة الرواتب، والتأخيرات (أكثر من 15 دقيقة) مع خصم مقترح — للمالك */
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
                   count(*) filter (where t.late_min > 15) late_count, coalesce(sum(t.late_min) filter (where t.late_min > 15), 0) late_min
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
     where t.cafe_id = p_cafe and t.late_min > 15 and (t.in_at at time zone 'Asia/Damascus')::date between p_from and p_to), '[]'::jsonb));
end $$;

/** قرار المالك في تأخير: خصم بمبلغ يحدده (يُسجَّل «خصم» في الرواتب)، أو تجاوز، أو إلغاء التجاوز */
create or replace function public.team_late_decide(p_cafe uuid, p_att bigint, p_action text, p_amount bigint default null, p_ref text default null)
returns void language plpgsql security definer set search_path to '' as $$
declare v_role public.cafe_role := private.acc_assert(p_cafe); v_t public.team_attendance; v_emp bigint; v_d public.team_late_decisions;
begin
  if v_role <> 'owner' then raise exception 'قرار الخصم للمالك فقط'; end if;
  select * into v_t from public.team_attendance where id = p_att and cafe_id = p_cafe;
  if v_t.id is null or v_t.late_min <= 15 then raise exception 'سجل التأخير غير موجود'; end if;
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
