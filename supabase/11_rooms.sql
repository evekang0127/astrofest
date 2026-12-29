-- 클래스룸 수업을 '반 일정'과 '내 일정'으로 나눈 것을 본인 설정에 저장한다. {"수업 번호": "class" | "own" | "hide"}
begin;
alter table public.sp_settings add column rooms jsonb not null default '{}' check (jsonb_typeof(rooms) = 'object' and char_length(rooms::text) <= 4000);
grant insert (rooms), update (rooms) on public.sp_settings to authenticated;
commit;
