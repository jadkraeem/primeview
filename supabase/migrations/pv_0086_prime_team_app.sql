-- pv_0086: دوال تطبيق «برايم تيم» المستقل (https://jadkraeem.github.io/primeteam/).
-- pt_my_work: كل أماكن عمل المستخدم في طلب واحد (المشروع وشعاره ولونه، دوره، دوامه، نداءاته، المشروع الخاص، والإدارة).
-- pt_my_attendance: سجل حضوري أنا في شهر.

create or replace function public.pt_my_work()
returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(x order by x->>'name'), '[]'::jsonb) from (
    select jsonb_build_object('id', c.id, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
      'role', m.role::text, 'job', a.job, 'boss', m.role in ('owner', 'manager'),
      'duty', case when m.role = 'owner' then null else private.team_duty(c.id, m.user_id) end,
      'calls', '[]'::jsonb, 'external', private.team_external(c.id),
      'member_name', private.team_name(c.id, m.user_id)) x
      from public.cafe_members m join public.cafes c on c.id = m.cafe_id
      left join public.team_access a on a.cafe_id = c.id and a.user_id = m.user_id
     where m.user_id = auth.uid()
    union all
    select jsonb_build_object('id', c.id, 'name', c.name, 'logo_url', c.logo_url, 'brand_color', c.brand_color,
      'role', h.kind, 'job', a.job, 'boss', false,
      'duty', private.team_duty(c.id, h.user_id),
      'calls', case when private.orders_on(c.id) and private.team_external(c.id) is null then to_jsonb(private.hall_calls(c.id, h.user_id, h.kind)) else '[]'::jsonb end,
      'external', private.team_external(c.id),
      'member_name', private.team_name(c.id, h.user_id))
      from public.hall_staff h join public.cafes c on c.id = h.cafe_id
      left join public.employees e on e.id = h.employee_id
      left join public.team_access a on a.cafe_id = c.id and a.user_id = h.user_id
     where h.user_id = auth.uid() and h.active and (h.employee_id is null or (e.active and e.deleted_at is null))
  ) s;
$$;

create or replace function public.pt_my_attendance(p_cafe uuid, p_month text)
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare v_m date;
begin
  if auth.uid() is null then raise exception 'سجّل الدخول أولاً'; end if;
  if coalesce(p_month, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'الشهر غير صالح'; end if;
  v_m := (p_month || '-01')::date;
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'in_at', t.in_at, 'out_at', t.out_at, 'late_min', t.late_min,
      'minutes', floor(extract(epoch from coalesce(t.out_at, now()) - t.in_at) / 60)) order by t.in_at desc)
    from public.team_attendance t
   where t.cafe_id = p_cafe and t.user_id = auth.uid()
     and (t.in_at at time zone 'Asia/Damascus')::date between v_m and (v_m + interval '1 month' - interval '1 day')::date), '[]'::jsonb);
end $$;

revoke all on function public.pt_my_work(), public.pt_my_attendance(uuid, text) from public, anon;
grant execute on function public.pt_my_work(), public.pt_my_attendance(uuid, text) to authenticated;
