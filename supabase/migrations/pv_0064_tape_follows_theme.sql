-- طُبّقت على قاعدة البيانات مباشرة (2026-12-12)
-- عند تغيير ثيمة المشروع (لون الهوية) يعود لون شريط الإعلانات إلى «لون الهوية» تلقائياً.
create or replace function private.tape_follow_theme()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.brand_color is distinct from old.brand_color then
    update public.menu_style set tape_color = null where cafe_id = new.id and tape_color is not null;
  end if;
  return new;
end; $$;
revoke all on function private.tape_follow_theme() from public;
create or replace trigger cafes_tape_follow_theme after update of brand_color on public.cafes
for each row execute function private.tape_follow_theme();
