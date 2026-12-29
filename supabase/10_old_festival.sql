-- 옛 ASTROFEST 축제 페이지는 로그인 없이 쓸 수 있어, 누가 계속 보내면 함께 쓰는 데이터베이스가 가득 찰 수 있다.
-- 축제 페이지는 그대로 두고 하루에 받을 수 있는 양과 글자 수만 제한한다.
begin;
create function astrofest.guard_volume() returns trigger language plpgsql security definer set search_path = '' as $$
declare n bigint;
begin
  execute format('select count(*) from astrofest.%I where created_at > now() - interval ''1 day''', tg_table_name) into n;
  if tg_table_name = 'visitor_logs' then
    if n >= 2000 then return null; end if;        -- 방문 기록은 조용히 건너뛴다
    new.session_id := left(new.session_id, 100); new.user_agent := left(new.user_agent, 300); new.referrer := left(new.referrer, 300); new.page := left(new.page, 200);
  elsif n >= 200 then raise exception '오늘은 더 받을 수 없습니다. 내일 다시 시도하세요.';
  elsif char_length(new.email) > 200 then raise exception '이메일을 확인하세요.';
  elsif tg_table_name = 'registrations' then
    if char_length(new.phone) > 30 then raise exception '전화번호를 확인하세요.'; end if;
  end if;
  return new;
end $$;
revoke execute on function astrofest.guard_volume() from public;
create trigger guard_volume before insert on astrofest.visitor_logs for each row execute function astrofest.guard_volume();
create trigger guard_volume before insert on astrofest.registrations for each row execute function astrofest.guard_volume();
create trigger guard_volume before insert on astrofest.inquiries for each row execute function astrofest.guard_volume();
commit;
