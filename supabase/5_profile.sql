-- 내 프로필: 진행 상황, 설정, 노트(본인만), 로그인 기록(선생님·관리자만)
begin;
create table public.sp_progress (           -- 학생마다 표시한 진행 상황
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  assessment_id uuid not null references public.sp_assessments(id) on delete cascade,
  status text not null check (status in ('todo', 'doing', 'done')),
  updated_at timestamptz not null default now(),
  primary key (user_id, assessment_id)
);
create index sp_progress_assessment on public.sp_progress(assessment_id);
create table public.sp_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  grade smallint check (grade between 1 and 3),
  class_no smallint check (class_no between 1 and 20),
  mode text not null default 'light' check (mode in ('light', 'dark', 'system')),
  updated_at timestamptz not null default now()
);
create table public.sp_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null default '' check (char_length(title) <= 100),
  body text not null default '' check (char_length(body) <= 20000),
  day date,                                  -- 적으면 본인 달력에 표시된다
  links jsonb not null default '[]' check (jsonb_typeof(links) = 'array' and jsonb_array_length(links) <= 30 and char_length(links::text) <= 40000),
  files jsonb not null default '[]' check (jsonb_typeof(files) = 'array' and jsonb_array_length(files) <= 20 and char_length(files::text) <= 20000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index sp_notes_user on public.sp_notes(user_id, updated_at desc);

create function public.sp_touch() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'sp_notes' and tg_op = 'INSERT' then
    if not exists (select 1 from public.sp_notes where id = new.id)
       and (select count(*) from public.sp_notes where user_id = new.user_id) >= 200 then
      raise exception '노트는 200개까지 만들 수 있습니다. 안 쓰는 노트를 삭제하세요.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger sp_touch before insert or update on public.sp_progress for each row execute function public.sp_touch();
create trigger sp_touch before insert or update on public.sp_settings for each row execute function public.sp_touch();
create trigger sp_touch before insert or update on public.sp_notes for each row execute function public.sp_touch();

alter table public.sp_progress enable row level security;
alter table public.sp_settings enable row level security;
alter table public.sp_notes enable row level security;
revoke all on public.sp_progress, public.sp_settings, public.sp_notes from public, anon, authenticated;
grant select, insert (assessment_id, status), update (assessment_id, status) on public.sp_progress to authenticated;
grant select, insert (grade, class_no, mode), update (grade, class_no, mode) on public.sp_settings to authenticated;
grant select, insert (id, title, body, day, links, files), update (id, title, body, day, links, files), delete on public.sp_notes to authenticated;
-- 선생님과 관리자도 남의 진행 상황과 노트는 볼 수 없다
create policy prog_own on public.sp_progress for all to authenticated using (user_id = (select auth.uid()) and (select public.sp_is_member())) with check (user_id = (select auth.uid()) and (select public.sp_is_member()));
create policy set_own  on public.sp_settings for all to authenticated using (user_id = (select auth.uid()) and (select public.sp_is_member())) with check (user_id = (select auth.uid()) and (select public.sp_is_member()));
create policy note_own on public.sp_notes for all to authenticated using (user_id = (select auth.uid()) and (select public.sp_is_member())) with check (user_id = (select auth.uid()) and (select public.sp_is_member()));

-- ===== 로그인 기록: 비밀번호와 IP는 저장하지 않는다. 90일이 지나면 지운다 =====
create table public.sp_logins (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  email text not null,
  role text not null,
  kind text not null check (kind in ('login', 'auto', 'logout')),
  device text not null default '' check (char_length(device) <= 40),
  session_id uuid
);
create index sp_logins_at on public.sp_logins(at desc);
create index sp_logins_email on public.sp_logins(email, at desc);
create index sp_logins_session on public.sp_logins(session_id, at desc);
alter table public.sp_logins enable row level security;
revoke all on public.sp_logins from public, anon, authenticated;
grant select (id, at, email, role, kind, device) on public.sp_logins to authenticated;
create policy login_read on public.sp_logins for select to authenticated using ((select public.sp_is_teacher()) or (select public.sp_is_admin()));
create view public.sp_accounts with (security_invoker = true) as
  select email, count(*) filter (where kind <> 'logout') as visits, max(at) as last_at,
    (array_agg(role order by at desc))[1] as role, (array_agg(device order by at desc))[1] as device
  from public.sp_logins group by email;
revoke all on public.sp_accounts from public, anon, authenticated;
grant select on public.sp_accounts to authenticated;

-- 이메일, 구분, 로그인인지 자동 로그인인지는 서버가 정한다
create function public.sp_visit(p_kind text, p_device text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare e text := public.sp_email(); sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid; k text;
begin
  if auth.uid() is null or not public.sp_is_member() then return; end if;
  k := case when p_kind = 'out' then 'logout' when sid is null or exists (select 1 from public.sp_logins where session_id = sid) then 'auto' else 'login' end;
  if k <> 'login' and exists (select 1 from public.sp_logins l where l.email = e and l.session_id is not distinct from sid
      and l.at > now() - interval '30 minutes' and (k = 'auto' or l.kind = 'logout')) then return; end if;
  insert into public.sp_logins(email, role, kind, device, session_id) values (e,
    case when public.sp_is_admin() then 'admin' when public.sp_is_teacher() then 'teacher'
      when exists (select 1 from public.sp_helpers h where h.email = e) then 'helper' else 'student' end,
    k, left(coalesce(p_device, ''), 40), sid);
  delete from public.sp_logins where at < now() - interval '90 days';
end $$;

-- ===== 노트 파일: 비공개 저장소. 자기 폴더에만 넣고 볼 수 있다 =====
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
  values ('sp-notes', 'sp-notes', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'application/octet-stream']);
create function public.sp_note_file(p text) returns boolean language sql stable set search_path = '' as $$
  select split_part(p, '/', 1) = (select auth.uid())::text and public.sp_is_member()
$$;
-- 한 사람 30MB, 전체 400MB. 저장 공간을 다른 앱과 함께 쓰기 때문에 상한을 둔다.
create function public.sp_note_room() returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata ->> 'size')::bigint) filter (where split_part(name, '/', 1) = auth.uid()::text), 0) < 31457280
     and count(*) filter (where split_part(name, '/', 1) = auth.uid()::text) < 300
     and coalesce(sum((metadata ->> 'size')::bigint), 0) < 419430400
  from storage.objects where bucket_id = 'sp-notes'
$$;
create policy sp_notes_read on storage.objects for select to authenticated using (bucket_id = 'sp-notes' and public.sp_note_file(name));
create policy sp_notes_add  on storage.objects for insert to authenticated with check (bucket_id = 'sp-notes' and public.sp_note_file(name) and public.sp_note_room());
create policy sp_notes_del  on storage.objects for delete to authenticated using (bucket_id = 'sp-notes' and public.sp_note_file(name));

-- 로그인 시각과 민원 시각을 맞춰 보면 익명 작성자를 짐작할 수 있으므로, 민원은 날짜와 순서만 보여 준다.
alter table public.sp_requests add column seq bigint generated always as identity,
  add column created_on date not null default (now() at time zone 'Asia/Seoul')::date;
grant select (seq, created_on) on public.sp_requests to authenticated;

revoke execute on function public.sp_touch(), public.sp_visit(text, text), public.sp_note_file(text), public.sp_note_room() from public, anon, authenticated;
grant execute on function public.sp_visit(text, text), public.sp_note_file(text), public.sp_note_room() to authenticated;
commit;
