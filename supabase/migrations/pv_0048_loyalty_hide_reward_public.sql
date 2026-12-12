-- قرار المالك: لا تُعلَن هدية بطاقة الأختام في أي مكان. صفحة الزبون العامة لم تعد تستلم اسم المكافأة (للموظف فقط، لإعدادات الولاء).
create or replace function private.loy_card_json(p_card bigint, p_staff boolean)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object('id', c.id, 'name', c.name,
      'phone', case when p_staff then c.phone else '09••••' || right(c.phone, 4) end,
      'token', case when p_staff then c.token end,
      'stamps', c.stamps, 'earned', c.earned, 'rewards', c.rewards, 'created_at', c.created_at, 'last_at', c.last_at,
      'needed', s.needed, 'reward', case when p_staff then s.reward end, 'ready', c.stamps >= s.needed)
  from public.loyalty_cards c cross join lateral private.loy_cfg(c.cafe_id) s where c.id = p_card;
$$;
