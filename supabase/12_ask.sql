-- 문의 개선: 제목, 과목·사이트 전체에 대한 문의, 해결 표시. 민원 개선: 선생님 답변, 쓴 사람이 직접 취소.
begin;
alter table public.sp_threads add column done boolean not null default false;      -- 묻는 사람이나 답하는 사람이 '해결'로 표시. 묻는 사람이 다시 쓰면 풀린다.

create or replace function public.sp_talk_rows(p_tag text default null) returns jsonb language sql stable security definer set search_path = '' as $$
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
        'done', s.done, 'wait', m.role = 'asker',
        'last', jsonb_build_object('n', m.n, 'me', m.author_email = s.e, 'name', public.sp_talk_name(m.role, m.author_email, s.is_public), 'body', left(m.body, 80)))
        -- 익명 질문은 그날의 맨 위에 둔다. 시각이 보이는 대화 사이에 끼면 언제 썼는지 짐작할 수 있다.
        order by case when s.is_public and m.role = 'asker' and m.author_email <> s.e
          then ((s.last_at at time zone 'Asia/Seoul')::date + 1)::timestamp at time zone 'Asia/Seoul' else s.last_at end desc, s.id)
        from seen s cross join lateral (select * from public.sp_messages q where q.thread_id = s.id order by q.n desc limit 1) m
        where s.is_public or s.r is not null), '[]'::jsonb)) as j
  )
  select case when md5(j::text) = p_tag then '{"same": true}'::jsonb else j || jsonb_build_object('tag', md5(j::text)) end from res
$$;

create or replace function public.sp_talk_put(p_thread uuid, p_role text, p_body text) returns void language plpgsql volatile security definer set search_path = '' as $$
declare e text := public.sp_email(); k integer;
begin
  if char_length(trim(coalesce(p_body, ''))) not between 1 and 1000 then raise exception '내용을 1자 이상 1000자 이하로 입력하세요.'; end if;
  perform pg_advisory_xact_lock(hashtext('sp_talk'), hashtext(e));      -- 한 사람이 동시에 여러 번 보내 개수 제한을 피하지 못하게 한다
  if (select count(*) from public.sp_messages where author_email = e and created_at > now() - interval '10 minutes') >= 30 then raise exception '잠시 후 다시 보내세요. 10분에 30개까지 보낼 수 있습니다.'; end if;
  if (select count(*) from public.sp_messages where author_email = e and created_at > now() - interval '1 day') >= 300 then raise exception '메시지는 하루에 300개까지 보낼 수 있습니다.'; end if;
  update public.sp_threads set last_at = now(), done = done and p_role <> 'asker' where id = p_thread;     -- 같은 대화에 동시에 쓰면 여기서 차례를 기다린다
  select coalesce(max(m.n), 0) + 1 into k from public.sp_messages m where m.thread_id = p_thread;
  insert into public.sp_messages(thread_id, author_email, role, body, n) values (p_thread, e, p_role, trim(p_body), k);
  insert into public.sp_talk_reads(email, thread_id, last_n) values (e, p_thread, k) on conflict (email, thread_id) do update set last_n = excluded.last_n;
end $$;

-- 새 문의. 수행평가 하나, 과목 전체(p_subject), 사이트 이용(둘 다 없음, 관리자에게만) 가운데 하나에 대해 묻는다.
drop function public.sp_talk_start(uuid, text, boolean, text);
create function public.sp_talk_start(p_assessment uuid, p_to text, p_public boolean, p_body text, p_subject uuid default null, p_topic text default null) returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare e text := public.sp_email(); sid uuid; lab text; tid uuid; top text := nullif(trim(regexp_replace(coalesce(p_topic, ''), '\s+', ' ', 'g')), '');
begin
  if not public.sp_is_member() then raise exception 'no' using errcode = '42501'; end if;
  if p_to is null or p_to not in ('teacher', 'helper', 'admin') then raise exception '받는 사람을 고르세요.'; end if;
  if char_length(top) > 40 then raise exception '제목은 40자까지 쓸 수 있습니다.'; end if;
  if p_assessment is not null then
    select a.subject_id, s.name || ', ' || a.title into sid, lab from public.sp_assessments a join public.sp_subjects s on s.id = a.subject_id where a.id = p_assessment;
    if sid is null then raise exception '삭제된 수행평가입니다. 새로고침하세요.'; end if;
  elsif p_subject is not null then
    select s.id, s.name || ', ' || coalesce(top, '과목 문의') into sid, lab from public.sp_subjects s where s.id = p_subject;
    if sid is null then raise exception '삭제된 과목입니다. 새로고침하세요.'; end if;
  else
    if p_to <> 'admin' then raise exception '받는 사람을 고르세요.'; end if;
    lab := '사이트, ' || coalesce(top, '이용 문의');
  end if;
  if sid is not null then
    if p_to = 'helper' and not exists (select 1 from public.sp_helpers where subject_id = sid) then raise exception '이 과목에는 일정 도우미가 없습니다.'; end if;
    if p_to = 'teacher' and public.sp_owns(sid) then raise exception '본인 과목입니다.'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('sp_talk'), hashtext(e));
  if (select count(*) from public.sp_threads where author_email = e and created_at > now() - interval '1 day') >= 10 then raise exception '문의는 하루에 10개까지 새로 만들 수 있습니다.'; end if;
  insert into public.sp_threads(subject_id, assessment_id, label, to_role, is_public, author_email) values (sid, p_assessment, lab, p_to, coalesce(p_public, false), e) returning id into tid;
  perform public.sp_talk_put(tid, 'asker', p_body);
  return tid;
end $$;

create function public.sp_talk_done(p_thread uuid, p_done boolean) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select public.sp_talk_role(t) from public.sp_threads t where t.id = p_thread) is null then raise exception 'no' using errcode = '42501'; end if;
  update public.sp_threads set done = coalesce(p_done, false) where id = p_thread;
end $$;

-- 민원 답변: 선생님·관리자가 쓰고 모두가 본다(고치는 권한은 진행 상황과 같다). 답하면 '요청 중'은 '요청 확인'이 된다.
alter table public.sp_requests add column reply text not null default '' check (char_length(reply) <= 500);
grant select (reply), update (reply) on public.sp_requests to authenticated;
create or replace function public.sp_requests_guard() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.reply := trim(new.reply);
    if new.reply <> '' and old.reply = '' and new.status = 'new' then new.status := 'seen'; end if;
    if new.status is distinct from old.status then new.status_at := now(); end if;
    return new;
  end if;
  perform pg_advisory_xact_lock(hashtext('sp_requests'), hashtext(new.author_email));
  if (select count(*) from public.sp_requests where author_email = new.author_email and created_at > now() - interval '1 day') >= 10 then
    raise exception '민원은 하루에 10개까지 남길 수 있습니다.';
  end if;
  return new;
end $$;

-- 내가 쓴 민원 가운데 아직 취소할 수 있는 것의 번호. 본인에게만 알려 준다.
create function public.sp_request_mine() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(q.id), '[]'::jsonb) from public.sp_requests q where public.sp_is_member() and q.author_email = public.sp_email() and q.status = 'new'
$$;
create function public.sp_request_cancel(p_id uuid) returns void language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.sp_is_member() then raise exception 'no' using errcode = '42501'; end if;
  delete from public.sp_requests where id = p_id and author_email = public.sp_email() and status = 'new';
  if not found then raise exception '이미 확인했거나 삭제된 민원은 취소할 수 없습니다.'; end if;
end $$;

revoke execute on function public.sp_talk_rows(text), public.sp_talk_put(uuid, text, text), public.sp_talk_start(uuid, text, boolean, text, uuid, text), public.sp_talk_done(uuid, boolean),
  public.sp_request_mine(), public.sp_request_cancel(uuid), public.sp_requests_guard() from public, anon, authenticated;
grant execute on function public.sp_talk_start(uuid, text, boolean, text, uuid, text), public.sp_talk_done(uuid, boolean), public.sp_request_mine(), public.sp_request_cancel(uuid) to authenticated;
commit;
