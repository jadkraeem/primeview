-- pv_0101: الدفع والمصاريف دون إنترنت في برايم كاش (الطلبات منذ pv_0015)
-- كل عملية تحمل رقماً مرجعياً من الجهاز فلا تتكرر، وتُسجَّل بوقتها الحقيقي (حتى 7 أيام) في الوردية المفتوحة عند وصولها.
-- (طُبِّقت عبر MCP)
alter table public.orders add column if not exists pay_ref text;
alter table public.expenses add column if not exists client_ref text;
create unique index if not exists orders_pay_ref_uq on public.orders (cafe_id, pay_ref) where pay_ref is not null;
create unique index if not exists expenses_client_ref_uq on public.expenses (cafe_id, client_ref) where client_ref is not null;

create or replace function private.device_time(p_at timestamptz)
returns timestamptz language sql stable set search_path to '' as $$
  select case when p_at between now() - interval '7 days' and now() + interval '5 minutes' then least(p_at, now()) else now() end;
$$;

-- p_id لطلب موجود في الخادم، أو p_order_ref لطلب حُفظ على الجهاز ووصل قبل دفعه
create or replace function public.order_pay_offline(p_ref text, p_cafe uuid, p_id bigint, p_order_ref text, p_method text, p_total bigint, p_at timestamptz)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_s public.shifts; v_o public.orders; v_at timestamptz := private.device_time(p_at);
begin
  perform private.acc_assert(p_cafe);
  if p_ref is null or p_ref !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'بيانات الدفع غير صالحة'; end if;
  if coalesce(p_method, '') not in ('cash', 'card', 'transfer') then raise exception 'اختر طريقة الدفع'; end if;
  perform pg_advisory_xact_lock(hashtext('order_pay_offline:' || p_cafe || ':' || p_ref));
  select * into v_o from public.orders where cafe_id = p_cafe and pay_ref = p_ref;
  if found then return private.order_json(v_o.id, true); end if;
  if p_id is not null then select * into v_o from public.orders where id = p_id and cafe_id = p_cafe for update;
  else select * into v_o from public.orders where client_ref = p_order_ref and cafe_id = p_cafe for update; end if;
  if v_o.id is null then raise exception 'الطلب غير موجود'; end if;
  if v_o.status = 'cancelled' then raise exception 'الطلب #% ملغى، فلم يُسجَّل دفعه', v_o.no; end if;
  if v_o.paid_at is not null then
    -- انقطع الاتصال بعد أن سجّل الخادم الدفع نفسه: نجاح لا خطأ
    if v_o.paid_by = auth.uid() and v_o.pay_method = p_method and abs(extract(epoch from v_o.paid_at - v_at)) < 180 then
      return private.order_json(v_o.id, true);
    end if;
    raise exception 'الطلب #% مدفوع مسبقاً', v_o.no;
  end if;
  v_s := private.open_shift(p_cafe);
  if v_s.id is null then raise exception 'افتح وردية من «الصندوق» ليُسجَّل الدفع المحفوظ'; end if;
  update public.orders set paid_at = v_at, pay_method = p_method, paid_by = auth.uid(), shift_id = v_s.id, pay_ref = p_ref, updated_at = now()
   where id = v_o.id;
  perform private.audit(p_cafe, 'الدفع', 'دفع دون إنترنت للطلب #' || v_o.no,
    'وقت الدفع ' || to_char(v_at at time zone 'Asia/Damascus', 'YYYY-MM-DD HH24:MI')
    || case when p_total is not null and p_total <> v_o.total then ' · المبلغ على الجهاز ' || private.fmt_money(p_total) || ' وفي النظام ' || private.fmt_money(v_o.total) else '' end);
  perform private.orders_ping(p_cafe, null, null);
  return private.order_json(v_o.id, true);
end $$;

create or replace function public.expense_add_ref(p_ref text, p_cafe uuid, p_amount bigint, p_category text, p_note text, p_from_drawer boolean, p_at timestamptz default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_id bigint; v_at timestamptz := private.device_time(p_at);
begin
  perform private.acc_assert(p_cafe);
  if p_ref is null or p_ref !~ '^[A-Za-z0-9-]{8,64}$' then raise exception 'بيانات المصروف غير صالحة'; end if;
  perform pg_advisory_xact_lock(hashtext('expense_add_ref:' || p_cafe || ':' || p_ref));
  select id into v_id from public.expenses where cafe_id = p_cafe and client_ref = p_ref;
  if found then return jsonb_build_object('id', v_id, 'repeated', true); end if;
  v_id := (public.expense_add(p_cafe, p_amount, p_category, p_note, p_from_drawer)->>'id')::bigint;
  update public.expenses set client_ref = p_ref where id = v_id;
  if v_at < now() - interval '2 minutes' then
    update public.expenses set created_at = v_at, day = (v_at at time zone 'Asia/Damascus')::date where id = v_id;
  end if;
  return jsonb_build_object('id', v_id);
end $$;

revoke execute on function private.device_time(timestamptz) from public, anon, authenticated;
revoke execute on function public.order_pay_offline(text, uuid, bigint, text, text, bigint, timestamptz), public.expense_add_ref(text, uuid, bigint, text, text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.order_pay_offline(text, uuid, bigint, text, text, bigint, timestamptz), public.expense_add_ref(text, uuid, bigint, text, text, boolean, timestamptz) to authenticated;
notify pgrst, 'reload schema';
