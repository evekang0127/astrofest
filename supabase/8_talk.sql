-- 연락: 수행평가마다 담당 선생님, 일정 도우미, 관리자에게 묻고 답한다(비공개 대화 또는 공개 질문).
-- 누가 보느냐에 따라 보이는 이름이 달라야 해서, 표는 모두 막고 아래 함수로만 읽고 쓴다.
begin;
create table public.sp_threads (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid references public.sp_subjects(id) on delete cascade,
  assessment_id uuid references public.sp_assessments(id) on delete set null,
  label text not null,
  to_role text not null check (to_role in ('teacher', 'helper', 'admin')),
  is_public boolean not null default false,
  author_email text not null,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now()
);
create index sp_threads_last on public.sp_threads(last_at desc);
create index sp_threads_author on public.sp_threads(author_email, created_at);
create index sp_threads_subject on public.sp_threads(subject_id);
create index sp_threads_assessment on public.sp_threads(assessment_id);
create table public.sp_messages (
  id bigint generated always as identity primary key,
  thread_id uuid not null references public.sp_threads(id) on delete cascade,
  author_email text not null,
  role text not null check (role in ('asker', 'teacher', 'helper', 'admin')),
  body text not null check (char_length(trim(body)) between 1 and 1000),
  created_at timestamptz not null default now(),
  n integer not null,          -- 대화 안에서의 순서. id는 다른 글과 견주면 쓴 시각을 짐작할 수 있어 밖으로 내보내지 않는다.
  unique (thread_id, n)
);
create index sp_messages_author on public.sp_messages(author_email, created_at);
create table public.sp_talk_reads (
  email text not null,
  thread_id uuid not null references public.sp_threads(id) on delete cascade,
  last_n integer not null default 0,
  primary key (email, thread_id)
);
create index sp_talk_reads_thread on public.sp_talk_reads(thread_id);
alter table public.sp_threads enable row level security;
alter table public.sp_messages enable row level security;
alter table public.sp_talk_reads enable row level security;
revoke all on public.sp_threads, public.sp_messages, public.sp_talk_reads from public, anon, authenticated;
create trigger sp_log after delete on public.sp_threads for each row execute function public.sp_write_log();

-- 이 대화에서 나는 누구인가. 답할 수 없는 사람이면 비어 있다.
-- 담당 선생님은 자기 과목의 도우미 대화도 본다. 관리자 앞 비공개 대화는 관리자만 본다.
create function public.sp_talk_role(t public.sp_threads) returns text language sql stable security definer set search_path = '' as $$
  select case when not public.sp_is_member() then null
    when t.author_email = public.sp_email() then 'asker'
    when (t.to_role <> 'admin' or t.is_public) and public.sp_owns(t.subject_id) then 'teacher'
    when (t.to_role = 'helper' or t.is_public) and exists (select 1 from public.sp_helpers h where h.subject_id = t.subject_id and h.email = public.sp_email()) then 'helper'
    when (t.to_role = 'admin' or t.is_public) and public.sp_is_admin() then 'admin' end
$$;

-- 글쓴이를 화면에 뭐라고 보여 줄까. 공개 질문을 쓴 사람은 답하는 사람에게도 익명이다.
create function public.sp_talk_name(p_role text, p_email text, p_public boolean) returns text language sql stable security definer set search_path = '' as $$
  select case p_role when 'teacher' then coalesce((select f.name from public.sp_staff f where f.email = p_email), '담당') || ' 선생님'
    when 'helper' then '일정 도우미' when 'admin' then '관리자' else case when p_public then '익명' else split_part(p_email, '@', 1) end end
$$;

-- 대화 목록. 화면이 가진 목록과 같으면(p_tag) 내용 없이 같다고만 답한다.
create function public.sp_talk_list(p_tag text default null) returns jsonb language sql stable security definer set search_path = '' as $$
  with me as materialized (
    select public.sp_email() as e, public.sp_is_admin() as adm,
      array(select s.id from public.sp_subjects s where public.sp_owns(s.id)) as own,
      array(select h.subject_id from public.sp_helpers h where h.email = public.sp_email()) as help
    where public.sp_is_member()
  ), ids as (
    -- 공개 질문이 많아도 내 대화가 밀려나지 않게 따로 고른다
    (select t.id from public.sp_threads t, me where t.author_email = me.e or (me.adm and t.to_role = 'admin')
      or (t.subject_id = any(me.own) and (t.is_public or t.to_role <> 'admin')) or (t.subject_id = any(me.help) and (t.is_public or t.to_role = 'helper'))
      order by t.last_at desc limit 100)
    union
    (select t.id from public.sp_threads t, me where t.is_public order by t.last_at desc limit 100)
  ), seen as (
    select t.*, me.e, public.sp_talk_role(t) as r from public.sp_threads t join ids on ids.id = t.id cross join me
  ), res as (
    select jsonb_build_object(
      'helped', coalesce((select jsonb_agg(distinct h.subject_id) from public.sp_helpers h, me), '[]'::jsonb),
      'threads', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'label', s.label, 'subject_id', s.subject_id, 'assessment_id', s.assessment_id, 'to', s.to_role, 'public', s.is_public, 'role', s.r,
        'who', case when s.r = 'asker' then '나' else public.sp_talk_name('asker', s.author_email, s.is_public) end,
        'answered', exists (select 1 from public.sp_messages a where a.thread_id = s.id and a.role <> 'asker'),
        'unread', s.r is not null and exists (select 1 from public.sp_messages u where u.thread_id = s.id and u.author_email <> s.e
          and u.n > coalesce((select x.last_n from public.sp_talk_reads x where x.email = s.e and x.thread_id = s.id), 0)),
        'last', jsonb_build_object('n', m.n, 'me', m.author_email = s.e, 'name', public.sp_talk_name(m.role, m.author_email, s.is_public), 'body', left(m.body, 80)))
        -- 익명 질문은 그날의 맨 위에 둔다. 시각이 보이는 대화 사이에 끼면 언제 썼는지 짐작할 수 있다.
        order by case when s.is_public and m.role = 'asker' and m.author_email <> s.e
          then ((s.last_at at time zone 'Asia/Seoul')::date + 1)::timestamp at time zone 'Asia/Seoul' else s.last_at end desc, s.id)
        from seen s cross join lateral (select * from public.sp_messages q where q.thread_id = s.id order by q.n desc limit 1) m
        where s.is_public or s.r is not null), '[]'::jsonb)) as j
  )
  select case when md5(j::text) = p_tag then '{"same": true}'::jsonb else j || jsonb_build_object('tag', md5(j::text)) end from res
$$;

-- 대화 하나의 글. 공개 질문의 시각은 날짜까지만 알려 준다(로그인 기록과 맞춰 보지 못하게).
create function public.sp_talk_open(p_thread uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select (select jsonb_agg(jsonb_build_object('n', m.n, 'me', m.author_email = public.sp_email(), 'role', m.role, 'body', m.body,
      'name', public.sp_talk_name(m.role, m.author_email, t.is_public), 'day', (m.created_at at time zone 'Asia/Seoul')::date,
      'at', case when t.is_public and m.role = 'asker' and m.author_email <> public.sp_email() then null else m.created_at end) order by m.n)
    from (select * from public.sp_messages q where q.thread_id = t.id order by q.n desc limit 200) m)
  from public.sp_threads t where t.id = p_thread and public.sp_is_member() and (t.is_public or public.sp_talk_role(t) is not null)
$$;

create function public.sp_talk_put(p_thread uuid, p_role text, p_body text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare e text := public.sp_email(); k integer;
begin
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 1000 then raise exception '내용을 1자 이상 1000자 이하로 입력하세요.'; end if;
  perform pg_advisory_xact_lock(hashtext('sp_talk'), hashtext(e));      -- 한 사람이 동시에 여러 번 보내 개수 제한을 피하지 못하게 한다
  if (select count(*) from public.sp_messages where author_email = e and created_at > now() - interval '10 minutes') >= 30 then raise exception '잠시 후 다시 보내세요. 10분에 30개까지 보낼 수 있습니다.'; end if;
  update public.sp_threads set last_at = now() where id = p_thread;     -- 같은 대화에 동시에 쓰면 여기서 차례를 기다린다
  select coalesce(max(m.n), 0) + 1 into k from public.sp_messages m where m.thread_id = p_thread;
  insert into public.sp_messages(thread_id, author_email, role, body, n) values (p_thread, e, p_role, trim(p_body), k);
  insert into public.sp_talk_reads(email, thread_id, last_n) values (e, p_thread, k) on conflict (email, thread_id) do update set last_n = excluded.last_n;
end $$;

create function public.sp_talk_start(p_assessment uuid, p_to text, p_public boolean, p_body text) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare e text := public.sp_email(); sid uuid; lab text := '사이트 문의'; tid uuid;
begin
  if not public.sp_is_member() then raise exception 'no' using errcode = '42501'; end if;
  if p_assessment is null then
    if p_to is distinct from 'admin' or p_public then raise exception '받는 사람을 고르세요.'; end if;
  else
    select a.subject_id, s.name || ', ' || a.title into sid, lab from public.sp_assessments a join public.sp_subjects s on s.id = a.subject_id where a.id = p_assessment;
    if sid is null then raise exception '삭제된 수행평가입니다. 새로고침하세요.'; end if;
    if p_to = 'helper' and not exists (select 1 from public.sp_helpers where subject_id = sid) then raise exception '이 과목에는 일정 도우미가 없습니다.'; end if;
    if p_to = 'teacher' and public.sp_owns(sid) then raise exception '본인 과목입니다.'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('sp_talk'), hashtext(e));
  if (select count(*) from public.sp_threads where author_email = e and created_at > now() - interval '1 day') >= 10 then raise exception '문의는 하루에 10개까지 새로 만들 수 있습니다.'; end if;
  insert into public.sp_threads(subject_id, assessment_id, label, to_role, is_public, author_email) values (sid, p_assessment, lab, p_to, coalesce(p_public, false), e) returning id into tid;
  perform public.sp_talk_put(tid, 'asker', p_body);
  return tid;
end $$;

create function public.sp_talk_say(p_thread uuid, p_body text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r text;
begin
  select public.sp_talk_role(t) into r from public.sp_threads t where t.id = p_thread;
  if r is null then raise exception 'no' using errcode = '42501'; end if;
  perform public.sp_talk_put(p_thread, r, p_body);
end $$;

-- 화면에 실제로 보인 글(p_n)까지만 읽음으로 남긴다.
create function public.sp_talk_read(p_thread uuid, p_n integer) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select public.sp_talk_role(t) from public.sp_threads t where t.id = p_thread) is null then return; end if;
  insert into public.sp_talk_reads as x (email, thread_id, last_n)
    select public.sp_email(), p_thread, least(greatest(coalesce(p_n, 0), 0), coalesce(max(m.n), 0)) from public.sp_messages m where m.thread_id = p_thread
    on conflict (email, thread_id) do update set last_n = greatest(x.last_n, excluded.last_n);
end $$;

-- 답이 없는 내 문의는 내가 지울 수 있다. 공개 질문은 담당 선생님과 관리자도 지울 수 있다(지운 기록이 남는다).
create function public.sp_talk_delete(p_thread uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
declare r text; pub boolean;
begin
  select public.sp_talk_role(t), t.is_public into r, pub from public.sp_threads t where t.id = p_thread;
  if not coalesce((r = 'asker' and not exists (select 1 from public.sp_messages where thread_id = p_thread and role <> 'asker')) or (pub and r in ('teacher', 'admin')), false) then
    raise exception 'no' using errcode = '42501'; end if;
  delete from public.sp_threads where id = p_thread;
end $$;

revoke execute on function public.sp_talk_role(public.sp_threads), public.sp_talk_name(text, text, boolean), public.sp_talk_list(text), public.sp_talk_open(uuid), public.sp_talk_put(uuid, text, text),
  public.sp_talk_start(uuid, text, boolean, text), public.sp_talk_say(uuid, text), public.sp_talk_read(uuid, integer), public.sp_talk_delete(uuid) from public, anon, authenticated;
grant execute on function public.sp_talk_list(text), public.sp_talk_open(uuid), public.sp_talk_start(uuid, text, boolean, text), public.sp_talk_say(uuid, text), public.sp_talk_read(uuid, integer), public.sp_talk_delete(uuid) to authenticated;
commit;
