-- 0245: 결산지원 방(PA) — 회사가 한 일을 대표님 텔레그램(쏭비서)으로도 알린다(2026-12-22 대표님 요청).
--
-- 길은 문서발송 알림(0204·0233)과 같다: DB 트리거 → pg_net → ssong-bot /notify → 텔레그램.
-- 헤더 x-ssong-notify = ssong_keys(label 'vercel').key_hash, ssong-bot 은 SSONG_NOTIFY_HASH 로 확인.
--
-- 대표님이 정한 것:
--   · 모든 결산지원 방(별도 · 연결, 담당 회계사가 누구든) — 회사 쪽에서 생긴 일이 인덕 직원에게 알림으로 갈 때
--   · 회사 메모 글은 보내지 않는다 — 그래서 알림 본문(body)을 넘기지 않고, 요청 건에서 칸을 다시 꺼낸다
--     (자료 제출만 파일 이름을 붙인다)
-- 회사에게 가는 알림(인덕 메모 · 보완 요청 · 공지)은 보내지 않는다: 받는 사람이 client_user 면 건너뜀.

create or replace function public.pa_ssong_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare h text; q public.pa_request; r public.pa_room; f text;
begin
  -- 무엇이 실패해도(표 · 키 · pg_net) 알림을 만든 회사 작업은 그대로 간다 — 전체를 감싼다.
  begin
    if new.kind not in ('pa_upload', 'pa_msg', 'pa_na') then return new; end if;
    if exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'client_user') then return new; end if;
    select * into q from public.pa_request where id = new.entity_id;
    if q.id is null then return new; end if;
    select * into r from public.pa_room where key = q.room_key;
    if new.kind = 'pa_upload' then
      select x.name into f from public.pa_request_file x where x.request_id = q.id order by x.at desc limit 1;
    end if;
    select k.key_hash into h from public.ssong_keys k where k.label = 'vercel' and k.active limit 1;
    if h is null then return new; end if;
    perform net.http_post(
      url := 'https://ssong-bot.vercel.app/notify',
      body := jsonb_build_object(
        'kind', 'pa', 'notifKind', new.kind, 'notificationId', new.id,
        'roomKey', r.key, 'roomName', format('%s FY%s %s · %s', r.name, r.fy, r.period, r.scope),
        'cpaName', r.cpa_name, 'requestId', q.id, 'item', public.pa_request_label(q), 'fileName', f),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-ssong-notify', h),
      timeout_milliseconds := 5000);
  exception when others then
    null; -- 텔레그램이 실패해도 JAYTAX 알림 · 회사 작업은 그대로 남는다
  end;
  return new;
end $$;

revoke all on function public.pa_ssong_notify() from public, anon, authenticated;

drop trigger if exists notifications_pa_ssong on public.notifications;
create trigger notifications_pa_ssong after insert on public.notifications
  for each row when (new.kind in ('pa_upload', 'pa_msg', 'pa_na'))
  execute function public.pa_ssong_notify();
