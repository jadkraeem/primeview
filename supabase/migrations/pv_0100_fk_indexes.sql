-- pv_0100: فهارس للمفاتيح الأجنبية التي نبّه إليها مستشار الأداء (طُبِّقت عبر MCP)
create index if not exists support_chats_cafe_idx on public.support_chats (cafe_id);
create index if not exists team_access_user_idx on public.team_access (user_id);
create index if not exists team_alerts_user_idx on public.team_alerts (user_id);
create index if not exists team_attendance_user_idx on public.team_attendance (user_id);
create index if not exists team_late_decisions_cafe_idx on public.team_late_decisions (cafe_id);
