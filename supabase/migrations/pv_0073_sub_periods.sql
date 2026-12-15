-- pv_0073: مدد اشتراك برايم كاش (شهري، 3 أشهر، 6 أشهر، سنوي…) بخصم لكل مدة يتحكم به مدير PrimeView.
-- المدد في pv_content.primecash.periods = [{months, off}] (off نسبة خصم %). دونها تُستعمل المدد الافتراضية.
-- الطلب يحفظ المدة ومجموعها، والتفعيل يقترح المدة نفسها.

alter table public.pv_orders add column if not exists months integer;
alter table public.pv_orders add column if not exists period_total integer;

-- المدد المسموحة: من الإعدادات، وإلا الافتراضية
create or replace function private.pc_periods()
returns table (months integer, off numeric) language sql stable set search_path = '' as $$
  with cfg as (select data #> '{primecash,periods}' p from public.pv_content where id = 1),
  rows as (
    select (x ->> 'months')::integer m, coalesce((x ->> 'off')::numeric, 0) o
      from cfg, jsonb_array_elements(case when jsonb_typeof(cfg.p) = 'array' then cfg.p else '[]'::jsonb end) x
     where (x ->> 'months') ~ '^[0-9]{1,2}$' and coalesce((x ->> 'enabled')::boolean, true)
  )
  select r.m, least(greatest(r.o, 0), 90) from rows r where r.m between 1 and 36
  union all
  select d.m, d.o from (values (1, 0::numeric), (3, 0), (6, 5), (12, 15)) d(m, o) where not exists (select 1 from rows where m between 1 and 36);
$$;

create or replace function private.pc_apply_period(p_res jsonb, p_months integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_off numeric; v_total integer;
begin
  select p.off into v_off from private.pc_periods() p where p.months = p_months limit 1;
  if v_off is null then raise exception 'مدة الاشتراك غير متاحة'; end if;
  v_total := round((p_res ->> 'monthly')::numeric * p_months * (1 - v_off / 100))::integer;
  update public.pv_orders set months = p_months, period_total = v_total where ref = p_res ->> 'ref';
  return p_res || jsonb_build_object('months', p_months, 'off', v_off, 'period_total', v_total);
end;
$$;

create or replace function public.pc_submit_plan(p_name text, p_phone text, p_business text, p_kind text, p_plan text, p_selection jsonb, p_note text, p_months integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(btrim(p_plan), '') = '' then raise exception 'اختر الباقة'; end if;
  if not exists (select 1 from private.pc_periods() p where p.months = p_months) then raise exception 'مدة الاشتراك غير متاحة'; end if;
  return private.pc_apply_period(private.pc_order_core(p_name, p_phone, p_business, p_kind, p_plan, p_selection, p_note), p_months);
end;
$$;

create or replace function public.pc_submit_request(p_name text, p_phone text, p_business text, p_kind text, p_selection jsonb, p_note text, p_months integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from private.pc_periods() p where p.months = p_months) then raise exception 'مدة الاشتراك غير متاحة'; end if;
  return private.pc_apply_period(private.pc_order_core(p_name, p_phone, p_business, p_kind, null, p_selection, p_note), p_months);
end;
$$;

revoke all on function public.pc_submit_plan(text, text, text, text, text, jsonb, text, integer) from public;
revoke all on function public.pc_submit_request(text, text, text, text, jsonb, text, integer) from public;
grant execute on function public.pc_submit_plan(text, text, text, text, text, jsonb, text, integer) to anon, authenticated;
grant execute on function public.pc_submit_request(text, text, text, text, jsonb, text, integer) to anon, authenticated;
revoke all on function private.pc_periods() from public;
revoke all on function private.pc_apply_period(jsonb, integer) from public;
