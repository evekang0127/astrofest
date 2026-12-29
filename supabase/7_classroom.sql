-- 구글 클래스룸: 본인이 연결했을 때만 본인의 과제 일정을 가져온다. 가져오는 일은 서버 함수(sp-classroom)가 한다.
begin;
create table public.sp_classroom_link (
  user_id uuid primary key references auth.users(id) on delete cascade,
  token text not null,                       -- 암호화한 연결 정보. 화면(API)으로는 읽을 수 없다.
  synced_at timestamptz, error text,
  connected_at timestamptz not null default now()
);
create table public.sp_classroom (
  user_id uuid not null references auth.users(id) on delete cascade,
  work_id text not null, course_id text not null, course_name text not null, title text not null,
  detail text not null default '', link text not null default '',
  due_at timestamptz not null,
  submitted boolean not null default false,
  status text not null default 'todo' check (status in ('todo', 'doing', 'done')),
  primary key (user_id, work_id)
);
alter table public.sp_classroom_link enable row level security;
alter table public.sp_classroom enable row level security;
revoke all on public.sp_classroom_link, public.sp_classroom from public, anon, authenticated;
grant select (user_id, synced_at, error, connected_at) on public.sp_classroom_link to authenticated;
grant select, update (status) on public.sp_classroom to authenticated;
create policy link_own on public.sp_classroom_link for select to authenticated using (user_id = (select auth.uid()) and (select public.sp_is_member()));
create policy room_read on public.sp_classroom for select to authenticated using (user_id = (select auth.uid()) and (select public.sp_is_member()));
create policy room_mark on public.sp_classroom for update to authenticated using (user_id = (select auth.uid()) and (select public.sp_is_member())) with check (user_id = (select auth.uid()) and (select public.sp_is_member()));
commit;
