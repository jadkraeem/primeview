-- pv_0081: اسم فارغ لا يُعرض: يُستعمل الاسم التالي ثم أول البريد ثم «موظف»
create or replace function private.team_name(p_cafe uuid, p_user uuid)
returns text language sql stable security definer set search_path to '' as $$
  select coalesce((select nullif(btrim(name), '') from public.team_people where user_id = p_user),
                  (select nullif(btrim(name), '') from public.cafe_members where cafe_id = p_cafe and user_id = p_user),
                  (select nullif(btrim(name), '') from public.hall_staff where cafe_id = p_cafe and user_id = p_user),
                  (select split_part(email, '@', 1) from auth.users where id = p_user and email not like '%@pin.primeview.app'), 'موظف');
$$;
