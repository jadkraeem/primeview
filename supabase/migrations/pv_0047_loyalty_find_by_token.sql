-- ماسح بطاقة الولاء: يجد الموظف المسجَّل البطاقة من رمزها (رمز QR). الدالة العامة تُخفي رقم الجوال، فلا تصلح لذلك.
create or replace function public.loyalty_find_token(p_cafe uuid, p_token uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare v_id bigint;
begin
  perform private.loy_assert(p_cafe, false);
  select id into v_id from public.loyalty_cards where cafe_id = p_cafe and token = p_token;
  return case when v_id is null then jsonb_build_object('found', false) else private.loy_card_json(v_id, true) end;
end;
$$;
revoke all on function public.loyalty_find_token(uuid, uuid) from public, anon;
grant execute on function public.loyalty_find_token(uuid, uuid) to authenticated;
