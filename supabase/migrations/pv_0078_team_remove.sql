-- pv_0078: إزالة موظف من الفريق (المالك، والمدير لغير المديرين).
-- يبقى سجل حضوره للتقارير، وتُغلق جلساته إن لم يكن له نشاط آخر.
create or replace function public.team_remove(p_cafe uuid, p_user uuid)
returns void language plpgsql security definer set search_path to '' as $$
declare v_me public.cafe_role := private.team_admin(p_cafe); v_name text := private.team_name(p_cafe, p_user);
begin
  if p_user = auth.uid() then raise exception 'لا يمكنك إزالة نفسك'; end if;
  if exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user and (role = 'owner' or (role = 'manager' and v_me <> 'owner'))) then
    raise exception 'لا يمكن إزالة هذا الحساب';
  end if;
  if not exists (select 1 from public.cafe_members where cafe_id = p_cafe and user_id = p_user)
     and not exists (select 1 from public.hall_staff where cafe_id = p_cafe and user_id = p_user and active) then
    raise exception 'الموظف غير موجود';
  end if;
  delete from public.cafe_members where cafe_id = p_cafe and user_id = p_user;
  update public.hall_staff set active = false where cafe_id = p_cafe and user_id = p_user;
  delete from public.team_access where cafe_id = p_cafe and user_id = p_user;
  update public.team_attendance set out_at = now() where cafe_id = p_cafe and user_id = p_user and out_at is null;
  if not exists (select 1 from public.cafe_members m where m.user_id = p_user)
     and not exists (select 1 from public.hall_staff h where h.user_id = p_user and h.active) then
    delete from auth.refresh_tokens where user_id = p_user::text;
    delete from auth.sessions where user_id = p_user;
    update public.push_devices set off_at = now() where user_id = p_user and off_at is null;
  end if;
  perform private.audit(p_cafe, 'team_remove', v_name, '');
end $$;
revoke all on function public.team_remove(uuid, uuid) from public, anon;
grant execute on function public.team_remove(uuid, uuid) to authenticated;
