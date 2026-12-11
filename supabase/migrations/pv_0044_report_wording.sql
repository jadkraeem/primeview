-- pv_0044 — صياغة التقرير اليومي: اسم اليوم (تقرير ما بعد منتصف الليل يخص اليوم المنتهي)، والخسارة بكلمة لا بإشارة ناقص
create or replace function private.day_name(p date) returns text
language sql immutable set search_path to '' as $function$
  select (array['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'])[extract(dow from p)::int + 1];
$function$;
create or replace function private.net_text(p bigint) returns text
language sql immutable set search_path to '' as $function$
  select case when p < 0 then 'المصاريف أكثر من المبيعات بـ ' || private.fmt_money(-p) else 'الصافي ' || private.fmt_money(p) end;
$function$;
revoke all on function private.day_name(date), private.net_text(bigint) from public, anon, authenticated;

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
    return jsonb_build_object('title', 'تقرير ' || private.day_name(p_day) || '، كل الفروع: ' || private.fmt_money(v_total),
      'body', left(private.net_text(v_total - v_exp) || E'\n' || array_to_string(v_lines, E'\n'), 600),
      'path', '', 'tag', 'report-' || p_day, 'ttl', 43200, 'users', jsonb_build_array(p_user));
  end if;
  return jsonb_build_object('title', 'تقرير ' || private.day_name(p_day) || ': ' || private.fmt_money(v_total),
    'body', array_to_string(array_remove(array[
      'المصاريف ' || private.fmt_money(v_exp) || ' · ' || private.net_text(v_total - v_exp),
      case when (v_one ->> 'orders')::int > 0 then 'العمليات ' || (v_one ->> 'orders') || case when (v_one ->> 'unpaid')::int > 0 then ' · لم يُقبض ' || private.fmt_money((v_one ->> 'unpaid_total')::bigint) else '' end end,
      nullif(concat_ws(' · ', case when (v_one ->> 'diff')::bigint < 0 then 'نقص في الصندوق ' || private.fmt_money(-(v_one ->> 'diff')::bigint)
           when (v_one ->> 'diff')::bigint > 0 then 'زيادة في الصندوق ' || private.fmt_money((v_one ->> 'diff')::bigint)
           when (v_one ->> 'shifts')::int > 0 then 'الصندوق مطابق' end,
        case when (v_one ->> 'open')::boolean then 'توجد وردية مفتوحة' end), ''),
      case when v_one ->> 'top' is not null then 'الأكثر مبيعاً: ' || (v_one ->> 'top') end], null), E'\n'),
    'path', 'reports?day=' || p_day, 'cafe', v_id, 'tag', 'report-' || p_day, 'ttl', 43200, 'users', jsonb_build_array(p_user));
end;
$function$;
