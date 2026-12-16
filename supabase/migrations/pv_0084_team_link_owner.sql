-- pv_0084: ربط مالك المشروع الخاص بتطبيق الفريق تلقائياً — بلا رموز يصدرها مدير برايم فيو.
-- مدير المشروع (مثل ديلي دوز) يضغط «فريق العمل» داخل نظامه، فتتحقق دالة «team» في الخادم من هويته عبر جسر المشروع المسجّل
-- (bridge_url في team_projects)، ثم تُنشأ دعوة مالك لمرة واحدة ويُفتح التطبيق برمزها مباشرة.
alter table public.team_invites alter column created_by drop not null;
alter table public.team_invites add column if not exists ext_ref text;

/** للخادم فقط: دعوة مالك جديدة لمدير مشروع خاص (تُلغى دعواته السابقة غير المستعملة) */
create or replace function public.team_link_owner(p_project text, p_ext text, p_name text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_p public.team_projects; v_code text := private.team_new_code(); v_ref text; v_name text;
begin
  select * into v_p from public.team_projects where project = p_project;
  if v_p.cafe_id is null then raise exception 'المشروع غير مربوط بتطبيق الفريق'; end if;
  if coalesce(p_ext, '') = '' then raise exception 'هوية غير صالحة'; end if;
  v_ref := p_project || ':' || p_ext;
  v_name := left(coalesce(nullif(btrim(p_name), ''), 'المدير'), 40);
  update public.team_invites set revoked_at = now()
   where ext_ref = v_ref and used_at is null and revoked_at is null;
  insert into public.team_invites (cafe_id, code_hash, name, role, job, as_owner, expires_at, created_by, ext_ref)
  values (v_p.cafe_id, private.team_code_hash(v_code), v_name, 'manager', 'المالك', true, now() + interval '2 hours', null, v_ref);
  return jsonb_build_object('code', v_code);
end $$;
revoke all on function public.team_link_owner(text, text, text) from public, anon, authenticated;
grant execute on function public.team_link_owner(text, text, text) to service_role;

/** للخادم فقط: رابط جسر المشروع المسجّل (للتحقق من هوية مديره) */
create or replace function public.team_project_bridge(p_project text)
returns text language sql stable security definer set search_path to '' as $$
  select bridge_url from public.team_projects where project = p_project;
$$;
revoke all on function public.team_project_bridge(text) from public, anon, authenticated;
grant execute on function public.team_project_bridge(text) to service_role;
