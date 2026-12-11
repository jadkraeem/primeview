-- pv_0027: بطاقات الولاء غير المستعملة منذ سنة تُحذف (قرار المالك 2026-12-11)
-- «غير مستعملة» = لا ختم ولا مكافأة ولا تعديل منذ سنة (loyalty_cards.last_at يُحدَّث مع كل حركة في private.loy_move).
-- الحذف يحذف سجل أختامها (loyalty_moves: on delete cascade) ويفكّ ارتباط طلباتها (orders.loyalty_card_id: on delete set null).
-- قبل الحذف نضع loyalty_stamped = false على تلك الطلبات، لأن مشغّل loy_order_stamp يحاول «استرجاع الختم» عند فكّ الارتباط،
-- وذلك سيكتب حركة لبطاقة قيد الحذف فيفشل كل شيء. تحديث loyalty_stamped وحده لا يشغّل أي مشغّل.
-- المبالغ والطلبات نفسها لا تتغيّر.

create or replace function private.privacy_retention()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_orders int;
  v_pins int;
  v_cards int;
begin
  -- ١) الطلبات الأقدم من سنة: يُمسح اسم الزبون ورقمه وملاحظته، وتبقى المبالغ والأصناف
  update public.orders
     set customer_name = '', customer_phone = '', note = ''
   where created_at < now() - interval '1 year'
     and (customer_name <> '' or customer_phone <> '' or note <> '');
  get diagnostics v_orders = row_count;

  -- ٢) عنوان IP لمحاولات دخول الموظفين بالرمز: يلزم 15 دقيقة فقط
  update public.pin_attempts
     set ip = ''
   where at < now() - interval '1 day'
     and ip <> '';
  get diagnostics v_pins = row_count;

  -- ٣) بطاقات الولاء غير المستعملة منذ سنة
  update public.orders o
     set loyalty_stamped = false
    from public.loyalty_cards c
   where o.loyalty_card_id = c.id
     and c.last_at < now() - interval '1 year'
     and o.loyalty_stamped;
  delete from public.loyalty_cards
   where last_at < now() - interval '1 year';
  get diagnostics v_cards = row_count;

  return jsonb_build_object('orders', v_orders, 'pin_attempts', v_pins, 'loyalty_cards', v_cards, 'at', now());
end;
$$;

revoke all on function private.privacy_retention() from public, anon, authenticated;
