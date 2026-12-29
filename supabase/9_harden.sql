-- 보안 강화와 개인정보 동의 기록
begin;
-- ===== 1. 누구인지 확인하기 =====
-- 토큰에 적힌 이메일만 믿지 않고, 구글이 확인해 준 계정인지 서버의 기록과 다시 맞춰 본다.
--  · 구글로 로그인한 접속만 인정한다. 누가 선생님 이메일로 비밀번호 계정을 먼저 만들어 두어도 들어올 수 없다.
--  · 학교 이메일은 학교가 관리하는 구글 계정(hd)일 때만 인정한다.
--  · 로그아웃한 접속은 토큰의 기한이 남아 있어도 바로 막힌다.
create or replace function public.sp_email() returns text language sql stable security definer set search_path = '' as $$
  select lower(i.identity_data ->> 'email') from auth.identities i
  where i.user_id = (select auth.uid()) and i.provider = 'google'
    and lower(i.identity_data ->> 'email') = lower(auth.jwt() ->> 'email')
    and i.identity_data ->> 'email_verified' = 'true'
    and (coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> '[{"method": "oauth"}]' or coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> '["oauth"]')
    and exists (select 1 from auth.sessions s where s.id = nullif(auth.jwt() ->> 'session_id', '')::uuid and s.user_id = i.user_id and (s.not_after is null or s.not_after > now()))
    and (not exists (select 1 from public.sp_domains d where d.domain = split_part(lower(i.identity_data ->> 'email'), '@', 2))
      or lower(i.identity_data -> 'custom_claims' ->> 'hd') = split_part(lower(i.identity_data ->> 'email'), '@', 2))
  limit 1
$$;
-- 확인이 무거워진 만큼 줄마다가 아니라 요청마다 한 번만 하게 한다.
alter policy subj_read on public.sp_subjects using ((select public.sp_is_member()));
alter policy asm_read on public.sp_assessments using ((select public.sp_is_member()));
alter policy req_read on public.sp_requests using ((select public.sp_is_member()));
alter policy req_edit on public.sp_requests using ((select public.sp_is_teacher()) or (select public.sp_is_admin())) with check ((select public.sp_is_teacher()) or (select public.sp_is_admin()));
alter policy req_del on public.sp_requests using ((select public.sp_is_teacher()) or (select public.sp_is_admin()));
alter policy help_read on public.sp_helpers using ((select public.sp_is_teacher()) and public.sp_owns(subject_id));
alter policy staff_read on public.sp_staff using ((select public.sp_is_admin()));

-- ===== 2. 개인정보 수집·이용 동의 =====
create table public.sp_consents (
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null check (version ~ '^\d{4}-\d\d-\d\d$'),        -- 동의한 안내문의 날짜
  agreed_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table public.sp_consents enable row level security;
revoke all on public.sp_consents from public, anon, authenticated;
create function public.sp_agree(p_version text) returns timestamptz language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.sp_is_member() then raise exception 'no' using errcode = '42501'; end if;
  if p_version is null or p_version !~ '^\d{4}-\d\d-\d\d$' or p_version > to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD') or p_version < '2026-12-01' then raise exception '새로고침한 뒤 다시 동의하세요.'; end if;
  insert into public.sp_consents(user_id, version) values (auth.uid(), p_version) on conflict do nothing;
  return (select agreed_at from public.sp_consents where user_id = auth.uid() and version = p_version);
end $$;
create or replace function public.sp_me() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'email', public.sp_email(), 'allowed', public.sp_is_member(),
    'admin', public.sp_is_admin(), 'teacher', public.sp_is_teacher(),
    'own', coalesce((select jsonb_agg(id) from public.sp_subjects s where public.sp_owns(s.id)), '[]'::jsonb),
    'helper', coalesce((select jsonb_agg(subject_id) from public.sp_helpers where email = public.sp_email() and public.sp_is_member()), '[]'::jsonb),
    'agreed', (select max(c.version) from public.sp_consents c where c.user_id = auth.uid()),
    'agreed_at', (select max(c.agreed_at) from public.sp_consents c where c.user_id = auth.uid()))
$$;
-- 동의하기 전에는 로그인 기록을 남기지 않는다
create or replace function public.sp_visit(p_kind text, p_device text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare e text := public.sp_email(); sid uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid; k text;
begin
  if auth.uid() is null or not public.sp_is_member() or not exists (select 1 from public.sp_consents c where c.user_id = auth.uid()) then return; end if;
  perform pg_advisory_xact_lock(hashtext('sp_visit'), hashtext(e));
  k := case when p_kind = 'out' then 'logout' when sid is null or exists (select 1 from public.sp_logins where session_id = sid) then 'auto' else 'login' end;
  if k <> 'login' and exists (select 1 from public.sp_logins l where l.email = e and l.session_id is not distinct from sid
      and l.at > now() - interval '30 minutes' and (k = 'auto' or l.kind = 'logout')) then return; end if;
  insert into public.sp_logins(email, role, kind, device, session_id) values (e,
    case when public.sp_is_admin() then 'admin' when public.sp_is_teacher() then 'teacher'
      when exists (select 1 from public.sp_helpers h where h.email = e) then 'helper' else 'student' end,
    k, left(coalesce(p_device, ''), 40), sid);
  delete from public.sp_logins where at < now() - interval '90 days';
end $$;

-- ===== 3. 개수·용량 제한 =====
-- 한꺼번에 여러 번 보내 제한을 피하지 못하게, 같은 사람의 요청은 차례로 센다. 저장 공간을 혼자 채우지 못하게 용량도 막는다.
create or replace function public.sp_limit() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'sp_subjects' then
    perform pg_advisory_xact_lock(hashtext('sp_limit'), hashtext(new.teacher_email));
    if (select count(*) from public.sp_subjects where teacher_email = new.teacher_email) >= 30 then
      raise exception '과목은 30개까지 추가할 수 있습니다.'; end if;
  elsif tg_table_name = 'sp_helpers' then
    perform pg_advisory_xact_lock(hashtext('sp_limit'), hashtext(new.subject_id::text));
    if (select count(*) from public.sp_helpers where subject_id = new.subject_id) >= 10 then
      raise exception '일정 도우미는 과목마다 10명까지 지정할 수 있습니다.'; end if;
  else
    perform pg_advisory_xact_lock(hashtext('sp_limit'), hashtext(new.subject_id::text));
    if (select count(*) from public.sp_assessments where subject_id = new.subject_id) >= 300 then
      raise exception '일정은 과목마다 300개까지 등록할 수 있습니다. 지난 일정을 삭제하세요.'; end if;
  end if;
  return new;
end $$;
create or replace function public.sp_requests_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then new.status_at := now(); end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('sp_requests'), hashtext(new.author_email));
  if (select count(*) from public.sp_requests where author_email = new.author_email and created_at > now() - interval '1 day') >= 10 then
    raise exception '민원은 하루에 10개까지 남길 수 있습니다.';
  end if;
  return new;
end $$;
create or replace function public.sp_touch() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'sp_notes' then
    perform pg_advisory_xact_lock(hashtext('sp_notes'), hashtext(new.user_id::text));
    if tg_op = 'INSERT' and not exists (select 1 from public.sp_notes where id = new.id)
       and (select count(*) from public.sp_notes where user_id = new.user_id) >= 200 then
      raise exception '노트는 200개까지 만들 수 있습니다. 안 쓰는 노트를 삭제하세요.';
    end if;
    if octet_length(new.title) + octet_length(new.body) + octet_length(new.links::text) + octet_length(new.files::text)
       + (select coalesce(sum(octet_length(n.title) + octet_length(n.body) + octet_length(n.links::text) + octet_length(n.files::text)), 0) from public.sp_notes n where n.user_id = new.user_id and n.id <> new.id) > 4194304 then
      raise exception '노트에 쓴 글이 너무 많습니다. 안 쓰는 노트를 삭제하세요.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
create or replace function public.sp_write_log() returns trigger language plpgsql security definer set search_path = '' as $$
declare who text := public.sp_email();
begin
  if who is not null and (select count(*) from public.sp_log where actor = who and at > now() - interval '1 day') >= 3000 then
    raise exception '하루에 바꿀 수 있는 횟수를 넘었습니다. 내일 다시 시도하세요.'; end if;
  insert into public.sp_log(actor, action, item, before, after) values (who, tg_op, tg_table_name,
    case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  delete from public.sp_log where at < now() - interval '180 days';
  return null;
end $$;
create index sp_log_actor on public.sp_log(actor, at);
create or replace function public.sp_talk_put(p_thread uuid, p_role text, p_body text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare e text := public.sp_email(); k integer;
begin
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 1000 then raise exception '내용을 1자 이상 1000자 이하로 입력하세요.'; end if;
  perform pg_advisory_xact_lock(hashtext('sp_talk'), hashtext(e));      -- 한 사람이 동시에 여러 번 보내 개수 제한을 피하지 못하게 한다
  if (select count(*) from public.sp_messages where author_email = e and created_at > now() - interval '10 minutes') >= 30 then raise exception '잠시 후 다시 보내세요. 10분에 30개까지 보낼 수 있습니다.'; end if;
  if (select count(*) from public.sp_messages where author_email = e and created_at > now() - interval '1 day') >= 300 then raise exception '메시지는 하루에 300개까지 보낼 수 있습니다.'; end if;
  update public.sp_threads set last_at = now() where id = p_thread;     -- 같은 대화에 동시에 쓰면 여기서 차례를 기다린다
  select coalesce(max(m.n), 0) + 1 into k from public.sp_messages m where m.thread_id = p_thread;
  insert into public.sp_messages(thread_id, author_email, role, body, n) values (p_thread, e, p_role, trim(p_body), k);
  insert into public.sp_talk_reads(email, thread_id, last_n) values (e, p_thread, k) on conflict (email, thread_id) do update set last_n = excluded.last_n;
end $$;

-- 연락 목록: 로그아웃한 접속에는 빈 목록 대신 null을 주어, 화면이 바로 로그인 화면으로 돌아가게 한다.
alter function public.sp_talk_list(text) rename to sp_talk_rows;
revoke execute on function public.sp_talk_rows(text) from public, anon, authenticated;
create function public.sp_talk_list(p_tag text default null) returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.sp_is_member() then public.sp_talk_rows(p_tag) end
$$;

-- 파일은 먼저 자리를 받아야 올릴 수 있다. 자리는 5개까지만 비워 둘 수 있어, 동시에 많이 올려 용량 제한을 넘기지 못한다.
create table public.sp_note_slots (
  path text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index sp_note_slots_user on public.sp_note_slots(user_id);
alter table public.sp_note_slots enable row level security;
revoke all on public.sp_note_slots from public, anon, authenticated;
create function public.sp_note_slot(p_note uuid) returns text language plpgsql volatile security definer set search_path = '' as $$
declare u uuid := auth.uid(); p text; mine bigint; cnt bigint; total bigint;
begin
  if not public.sp_is_member() or p_note is null then raise exception 'no' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('sp_note_slot'));
  delete from public.sp_note_slots where at < now() - interval '10 minutes';
  select coalesce(sum((o.metadata ->> 'size')::bigint) filter (where split_part(o.name, '/', 1) = u::text), 0), count(*) filter (where split_part(o.name, '/', 1) = u::text), coalesce(sum((o.metadata ->> 'size')::bigint), 0)
    into mine, cnt, total from storage.objects o where o.bucket_id = 'sp-notes';
  if mine >= 31457280 or cnt >= 300 or total >= 419430400 then raise exception '파일 저장 공간이 가득 찼습니다. 안 쓰는 파일을 빼 주세요.'; end if;
  if (select count(*) from public.sp_note_slots s where s.user_id = u and not exists (select 1 from storage.objects o where o.bucket_id = 'sp-notes' and o.name = s.path)) >= 5 then
    raise exception '파일을 너무 많이 올리고 있습니다. 10분 뒤 다시 시도하세요.'; end if;
  p := u || '/' || p_note || '/' || gen_random_uuid();
  insert into public.sp_note_slots(path, user_id) values (p, u);
  return p;
end $$;
create function public.sp_note_ready(p text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.sp_is_member() and exists (select 1 from public.sp_note_slots s where s.path = p and s.user_id = auth.uid() and s.at > now() - interval '10 minutes')
$$;
drop policy sp_notes_add on storage.objects;
create policy sp_notes_add on storage.objects for insert to authenticated with check (bucket_id = 'sp-notes' and public.sp_note_file(name) and public.sp_note_ready(name));
drop function public.sp_note_room();

revoke execute on function public.sp_talk_list(text), public.sp_agree(text), public.sp_note_slot(uuid), public.sp_note_ready(text) from public, anon, authenticated;
grant execute on function public.sp_talk_list(text), public.sp_agree(text), public.sp_note_slot(uuid), public.sp_note_ready(text) to authenticated;
commit;
