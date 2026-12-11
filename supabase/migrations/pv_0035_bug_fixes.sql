-- =========================================================
-- pv_0035: إصلاحات بعد فحص برايم كاش
-- 1) preorders_list: الطلب المفتوح الذي فات موعده يبقى ظاهراً حتى يُسلَّم أو يُلغى،
--    مهما قدُم (كان يختفي بعد يومين). يظهر عندما تشمل الفترة المطلوبة اليوم.
-- 2) credit_move: قفل سطر العميل قبل حساب الرصيد، كي لا تتجاوز عمليتان في اللحظة نفسها
--    سقف الدَّين أو المبلغ المتبقي. والصيغة القديمة (6 معاملات) تستدعي الجديدة بدل تكرارها.
-- =========================================================

create or replace function public.preorders_list(p_cafe uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today date := (now() at time zone 'Asia/Damascus')::date;
begin
  perform private.pc_assert(p_cafe, 'preorders');
  return coalesce((select jsonb_agg(to_jsonb(o) - 'cafe_id' order by o.due_at)
    from public.pc_preorders o where o.cafe_id = p_cafe
      and ((o.due_at at time zone 'Asia/Damascus')::date between p_from and p_to
        or (o.status in ('new', 'ready') and v_today between p_from and p_to
          and (o.due_at at time zone 'Asia/Damascus')::date < p_from))), '[]'::jsonb);
end;
$$;

create or replace function public.credit_move(p_ref uuid, p_cafe uuid, p_customer bigint, p_kind text, p_amount bigint, p_note text, p_cash boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_c public.pc_customers; v_bal bigint; v_id bigint; v_drawer boolean := false;
begin
  perform private.pc_assert(p_cafe, 'credit');
  select * into v_c from public.pc_customers where id = p_customer and cafe_id = p_cafe for update;
  select id into v_id from public.pc_ledger where cafe_id = p_cafe and client_ref = p_ref;
  if v_id is not null then return jsonb_build_object('id', v_id); end if;
  if v_c.id is null then raise exception 'العميل غير موجود'; end if;
  if p_kind not in ('debt', 'payment') then raise exception 'نوع الحركة غير صالح'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'اكتب المبلغ'; end if;
  select coalesce(sum(case when kind = 'debt' then amount else -amount end), 0) into v_bal
    from public.pc_ledger where customer_id = p_customer and voided_at is null;
  if p_kind = 'debt' and not v_c.active then raise exception 'هذا العميل موقوف عن الدَّين'; end if;
  if p_kind = 'debt' and v_c.credit_limit is not null and v_bal + p_amount > v_c.credit_limit then
    raise exception 'يتجاوز سقف الدَّين لهذا العميل (الرصيد الحالي %)', v_bal;
  end if;
  if p_kind = 'payment' and p_amount > v_bal then raise exception 'المبلغ أكبر من الدَّين المتبقي (%)', v_bal; end if;
  insert into public.pc_ledger (cafe_id, customer_id, kind, amount, note, by_name, client_ref)
  values (p_cafe, p_customer, p_kind, p_amount, btrim(coalesce(p_note, '')), coalesce(private.my_name(p_cafe), ''), p_ref)
  returning id into v_id;
  if p_kind = 'payment' and coalesce(p_cash, false) then
    v_drawer := private.drawer_add(p_cafe, 'credit', v_id, p_amount, 'تسديد من ' || v_c.name);
  end if;
  perform private.audit(p_cafe, case when p_kind = 'debt' then 'دَين على عميل' else 'تسديد من عميل' end, v_c.name,
    p_amount::text || case when v_drawer then ' (نقداً في الدرج)' else '' end);
  return jsonb_build_object('id', v_id, 'drawer', v_drawer);
end;
$$;

create or replace function public.credit_move(p_ref uuid, p_cafe uuid, p_customer bigint, p_kind text, p_amount bigint, p_note text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.credit_move(p_ref, p_cafe, p_customer, p_kind, p_amount, p_note, false);
$$;
