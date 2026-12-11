-- =========================================================
-- pv_0036: ثلاثة قرارات من المالك بعد فحص برايم كاش
-- 1) إلغاء طلب مسبق له عربون: إن أُعيد العربون نقداً يخرج من درج الوردية المفتوحة.
-- 2) القسط النقدي في المدرسة يدخل درج الوردية، وإلغاء الإيصال يُخرجه.
--    حركته في drawer_moves بمصدر credit (تسديد مستحق) مع fee_id، دون تغيير القيد الموجود.
-- 3) شراء المواد والهدر يحملان رقماً مرجعياً من الجهاز، فإعادة المحاولة بعد انقطاع لا تُسجّل مرتين.
-- الصيغ القديمة من الدوال باقية (تطبيق PrimeView والصفحات المفتوحة) وتستدعي الجديدة.
-- =========================================================

-- ---------- 1) الطلب المسبق ----------
create or replace function public.preorder_status(p_cafe uuid, p_id bigint, p_status text, p_refund boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.cafe_role := private.pc_assert(p_cafe, 'preorders'); v_o public.pc_preorders;
  v_in bigint; v_off bigint; v_want bigint; v_refund boolean := p_status = 'cancelled' and coalesce(p_refund, false); v_ok boolean := true;
begin
  if p_status is null or p_status not in ('new', 'ready', 'done', 'cancelled') then raise exception 'الحالة غير صالحة'; end if;
  if p_status = 'cancelled' and r not in ('owner', 'manager') then raise exception 'إلغاء الطلب للمالك أو المدير فقط'; end if;
  select * into v_o from public.pc_preorders where id = p_id and cafe_id = p_cafe for update;
  if v_o.id is null then raise exception 'الطلب غير موجود'; end if;
  -- ضغطة مكررة أو جهاز آخر سبقه: لا حركة ثانية في الدرج
  if v_o.status = p_status then return jsonb_build_object('drawer', 0, 'missed', 0); end if;
  update public.pc_preorders set status = p_status where id = p_id;
  select coalesce(sum(amount) filter (where not is_offset), 0), coalesce(sum(amount) filter (where is_offset), 0)
    into v_in, v_off from public.drawer_moves where cafe_id = p_cafe and source = 'deposit' and ref_id = p_id;
  v_want := case when p_status = 'done' then -v_in when v_refund then -v_o.deposit else 0 end;
  if v_want <> v_off then
    v_ok := private.drawer_add(p_cafe, 'deposit', p_id, v_want - v_off,
      case when p_status = 'done' then 'عربون مقبوض سابقاً: ' when v_refund then 'إعادة عربون طلب ملغى: ' else 'إرجاع خصم العربون: ' end || v_o.customer_name);
    if v_ok then
      update public.drawer_moves set is_offset = true
       where id = (select max(id) from public.drawer_moves where cafe_id = p_cafe and source = 'deposit' and ref_id = p_id);
    end if;
  end if;
  perform private.audit(p_cafe, 'حالة طلب مسبق', v_o.customer_name,
    p_status || case when v_refund and v_o.deposit > 0 then ' · أُعيد العربون ' || v_o.deposit else '' end);
  return jsonb_build_object('drawer', case when v_ok then v_want - v_off else 0 end, 'missed', case when v_ok then 0 else v_want - v_off end);
end;
$$;
create or replace function public.preorder_status(p_cafe uuid, p_id bigint, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.preorder_status(p_cafe, p_id, p_status, false);
end;
$$;

-- ---------- 2) الأقساط ----------
alter table public.drawer_moves add column if not exists fee_id bigint references public.pc_fee_payments(id);
create index if not exists drawer_moves_fee_idx on public.drawer_moves (fee_id) where fee_id is not null;

create or replace function private.drawer_fee(p_cafe uuid, p_fee bigint, p_amount bigint, p_note text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_shift bigint;
begin
  select id into v_shift from public.shifts where cafe_id = p_cafe and closed_at is null;
  if v_shift is null then return false; end if;
  insert into public.drawer_moves (cafe_id, shift_id, source, fee_id, amount, note, by_name)
  values (p_cafe, v_shift, 'credit', p_fee, p_amount, coalesce(p_note, ''), coalesce(private.my_name(p_cafe), ''));
  return true;
end;
$$;
revoke all on function private.drawer_fee(uuid, bigint, bigint, text) from public, anon, authenticated;

create or replace function public.school_pay(p_ref uuid, p_cafe uuid, p_student bigint, p_amount bigint, p_note text, p_cash boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_s public.pc_students; v_paid bigint; v_no integer; v_id bigint; v_drawer boolean := false;
begin
  perform private.pc_assert(p_cafe, 'school');
  -- قفل الطالب: قبضان في اللحظة نفسها لا يتجاوزان المتبقي
  select * into v_s from public.pc_students where id = p_student and cafe_id = p_cafe for update;
  select id, receipt_no into v_id, v_no from public.pc_fee_payments where cafe_id = p_cafe and client_ref = p_ref;
  if v_id is not null then return jsonb_build_object('id', v_id, 'receipt_no', v_no); end if;
  if v_s.id is null then raise exception 'الطالب غير موجود'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'اكتب المبلغ'; end if;
  select coalesce(sum(amount), 0) into v_paid from public.pc_fee_payments where student_id = p_student and voided_at is null;
  if v_s.fee_total > 0 and v_paid + p_amount > v_s.fee_total then raise exception 'المبلغ أكبر من المتبقي على الطالب (%)', v_s.fee_total - v_paid; end if;
  perform pg_advisory_xact_lock(hashtext('pc_receipt' || p_cafe::text));
  select coalesce(max(receipt_no), 0) + 1 into v_no from public.pc_fee_payments where cafe_id = p_cafe;
  insert into public.pc_fee_payments (cafe_id, student_id, receipt_no, amount, note, by_name, client_ref)
  values (p_cafe, p_student, v_no, p_amount, btrim(coalesce(p_note, '')), coalesce(private.my_name(p_cafe), ''), p_ref) returning id into v_id;
  if coalesce(p_cash, false) then v_drawer := private.drawer_fee(p_cafe, v_id, p_amount, 'قسط ' || v_s.name || ' · إيصال ' || v_no); end if;
  perform private.audit(p_cafe, 'قبض قسط', v_s.name, p_amount::text || case when v_drawer then ' (نقداً في الدرج)' else '' end);
  return jsonb_build_object('id', v_id, 'receipt_no', v_no, 'drawer', v_drawer);
end;
$$;
create or replace function public.school_pay(p_ref uuid, p_cafe uuid, p_student bigint, p_amount bigint, p_note text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.school_pay(p_ref, p_cafe, p_student, p_amount, p_note, false);
$$;

create or replace function public.school_void(p_cafe uuid, p_id bigint, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_n text; v_in bigint;
begin
  perform private.pc_assert(p_cafe, 'school', true);
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'اكتب سبب الإلغاء'; end if;
  update public.pc_fee_payments set voided_at = now(), void_reason = btrim(p_reason)
  where id = p_id and cafe_id = p_cafe and voided_at is null returning (select name from public.pc_students where id = student_id) into v_n;
  if v_n is null then raise exception 'الدفعة غير موجودة أو ملغاة'; end if;
  select coalesce(sum(amount), 0) into v_in from public.drawer_moves where cafe_id = p_cafe and fee_id = p_id;
  if v_in > 0 then perform private.drawer_fee(p_cafe, p_id, -v_in, 'إلغاء قسط ' || v_n); end if;
  perform private.audit(p_cafe, 'إلغاء إيصال قسط', v_n, btrim(p_reason));
end;
$$;

-- ---------- 3) المخزون ----------
alter table public.inv_moves add column if not exists client_ref uuid;
create unique index if not exists inv_moves_client_ref_key on public.inv_moves (cafe_id, client_ref) where client_ref is not null;

create or replace function public.inv_purchase(p_ref uuid, p_cafe uuid, p_material bigint, p_qty numeric, p_total bigint, p_as_expense boolean, p_from_drawer boolean, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_role public.cafe_role := private.inv_assert(p_cafe, false); v_m public.inv_materials; v_after numeric;
begin
  if v_role = 'kitchen' then raise exception 'تسجيل المشتريات للكاشير والإدارة'; end if;
  if p_qty is null or p_qty <= 0 or p_qty > 100000000 then raise exception 'اكتب الكمية'; end if;
  if p_total is null or p_total < 0 or p_total > 1000000000000 then raise exception 'السعر غير صالح'; end if;
  if char_length(btrim(coalesce(p_note, ''))) > 200 then raise exception 'الملاحظة طويلة'; end if;
  select * into v_m from public.inv_materials where id = p_material and cafe_id = p_cafe and active for update;
  if v_m.id is null then raise exception 'المادة غير موجودة'; end if;
  -- وصلت العملية سابقاً وضاع جوابها: لا تُسجَّل ثانية
  if p_ref is not null and exists (select 1 from public.inv_moves where cafe_id = p_cafe and client_ref = p_ref) then
    return jsonb_build_object('stock', v_m.stock, 'repeated', true);
  end if;
  if coalesce(p_as_expense, false) and p_total > 0 then
    perform public.expense_add(p_cafe, p_total, 'مواد أولية',
      left(v_m.name || case when btrim(coalesce(p_note, '')) <> '' then ' · ' || btrim(p_note) else '' end, 200), coalesce(p_from_drawer, false));
  end if;
  -- متوسط الكلفة: (الموجود × كلفته + المشترى بسعره) ÷ المجموع. الرصيد السالب يُعدّ صفراً
  update public.inv_materials set cost = case when greatest(v_m.stock, 0) + p_qty > 0
      then (greatest(v_m.stock, 0) * v_m.cost + p_total) / (greatest(v_m.stock, 0) + p_qty) else v_m.cost end
   where id = v_m.id;
  v_after := private.inv_move(p_cafe, v_m.id, 'purchase', p_qty, p_total, null, btrim(coalesce(p_note, '')));
  if p_ref is not null then
    update public.inv_moves set client_ref = p_ref where id = (select max(id) from public.inv_moves where cafe_id = p_cafe and material_id = v_m.id);
  end if;
  perform private.orders_ping(p_cafe, null, null);
  return jsonb_build_object('stock', v_after);
end;
$$;
create or replace function public.inv_purchase(p_cafe uuid, p_material bigint, p_qty numeric, p_total bigint, p_as_expense boolean, p_from_drawer boolean, p_note text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.inv_purchase(null::uuid, p_cafe, p_material, p_qty, p_total, p_as_expense, p_from_drawer, p_note);
$$;

create or replace function public.inv_waste(p_ref uuid, p_cafe uuid, p_material bigint, p_qty numeric, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_m public.inv_materials; v_after numeric;
begin
  perform private.inv_assert(p_cafe, false);
  if p_qty is null or p_qty <= 0 or p_qty > 100000000 then raise exception 'اكتب الكمية'; end if;
  if char_length(btrim(coalesce(p_note, ''))) not between 1 and 200 then raise exception 'اكتب السبب (مثلاً: انسكب، تلف)'; end if;
  select * into v_m from public.inv_materials where id = p_material and cafe_id = p_cafe and active for update;
  if v_m.id is null then raise exception 'المادة غير موجودة'; end if;
  if p_ref is not null and exists (select 1 from public.inv_moves where cafe_id = p_cafe and client_ref = p_ref) then
    return jsonb_build_object('stock', v_m.stock, 'repeated', true);
  end if;
  v_after := private.inv_move(p_cafe, v_m.id, 'waste', -p_qty, p_qty * v_m.cost, null, btrim(p_note));
  if p_ref is not null then
    update public.inv_moves set client_ref = p_ref where id = (select max(id) from public.inv_moves where cafe_id = p_cafe and material_id = v_m.id);
  end if;
  perform private.orders_ping(p_cafe, null, null);
  return jsonb_build_object('stock', v_after);
end;
$$;
create or replace function public.inv_waste(p_cafe uuid, p_material bigint, p_qty numeric, p_note text)
returns jsonb language sql security definer set search_path = '' as $$
  select public.inv_waste(null::uuid, p_cafe, p_material, p_qty, p_note);
$$;

-- ---------- الصلاحيات ----------
revoke all on function public.preorder_status(uuid, bigint, text, boolean) from public, anon;
revoke all on function public.school_pay(uuid, uuid, bigint, bigint, text, boolean) from public, anon;
revoke all on function public.inv_purchase(uuid, uuid, bigint, numeric, bigint, boolean, boolean, text) from public, anon;
revoke all on function public.inv_waste(uuid, uuid, bigint, numeric, text) from public, anon;
grant execute on function public.preorder_status(uuid, bigint, text, boolean) to authenticated;
grant execute on function public.school_pay(uuid, uuid, bigint, bigint, text, boolean) to authenticated;
grant execute on function public.inv_purchase(uuid, uuid, bigint, numeric, bigint, boolean, boolean, text) to authenticated;
grant execute on function public.inv_waste(uuid, uuid, bigint, numeric, text) to authenticated;
