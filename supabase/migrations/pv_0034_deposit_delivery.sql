-- =========================================================
-- pv_0034 — العربون عند التسليم
-- عند التسليم تُسجَّل الفاتورة الكاملة من شاشة البيع، والزبون يدفع الباقي فقط.
-- العربون دخل الدرج يوم قبضه، فيُخصم من درج وردية التسليم حتى لا يُحسب مرتين.
-- إذا أُرجع الطلب من «تم التسليم» إلى حالة سابقة، يُلغى هذا الخصم.
-- =========================================================

alter table public.drawer_moves add column if not exists is_offset boolean not null default false;

create or replace function public.preorder_status(p_cafe uuid, p_id bigint, p_status text)
returns void language plpgsql security definer set search_path to '' as $function$
declare r public.cafe_role := private.pc_assert(p_cafe, 'preorders'); v_n text; v_in bigint; v_off bigint; v_want bigint;
begin
  if p_status not in ('new', 'ready', 'done', 'cancelled') then raise exception 'الحالة غير صالحة'; end if;
  if p_status = 'cancelled' and r not in ('owner', 'manager') then raise exception 'إلغاء الطلب للمالك أو المدير فقط'; end if;
  update public.pc_preorders set status = p_status where id = p_id and cafe_id = p_cafe returning customer_name into v_n;
  if v_n is null then raise exception 'الطلب غير موجود'; end if;
  -- العربون النقدي المقبوض، وما خُصم منه عند التسليم
  select coalesce(sum(amount) filter (where not is_offset), 0), coalesce(sum(amount) filter (where is_offset), 0)
    into v_in, v_off from public.drawer_moves where cafe_id = p_cafe and source = 'deposit' and ref_id = p_id;
  v_want := case when p_status = 'done' then -v_in else 0 end;
  if v_want <> v_off and private.drawer_add(p_cafe, 'deposit', p_id, v_want - v_off,
       case when p_status = 'done' then 'عربون مقبوض سابقاً: ' else 'إرجاع خصم العربون: ' end || v_n) then
    update public.drawer_moves set is_offset = true
     where id = (select max(id) from public.drawer_moves where cafe_id = p_cafe and source = 'deposit' and ref_id = p_id);
  end if;
  perform private.audit(p_cafe, 'حالة طلب مسبق', v_n, p_status);
end;
$function$;
