-- 0233: 문서발송 진행 알림 주소를 쏭비서 서버(ssong-bot)로 옮긴다 — JAYTAX·쏭비서 코드 분리 2단계(2026-12-13)
--
-- 텔레그램은 이제 TheEssay82/ssong 의 ssong-bot 이 보낸다. jaytax-ssong-mcp 의 /notify 는 없어진다.
-- 바뀌는 것은 url 하나뿐 — 대상·헤더(x-ssong-notify = ssong_keys.key_hash)·본문은 0204 그대로.
-- ssong-bot 은 같은 해시를 환경변수 SSONG_NOTIFY_HASH 로 안다(약속: ssong-bot/README.md 「JAYTAX와의 약속」).

create or replace function public.ssong_notify_doc_send()
returns trigger
language plpgsql security definer set search_path = public as $$
declare h text; via_ssong boolean;
begin
  if new.deleted_at is not null then return new; end if;
  if new.status is not distinct from old.status and new.tracking_no is not distinct from old.tracking_no then return new; end if;
  via_ssong := exists (select 1 from public.ssong_requests r where new.id = any(r.created_ids));
  if not via_ssong and not exists (select 1 from public.profiles p where p.id = new.requester_id and p.role = 'superuser') then
    return new;
  end if;
  select k.key_hash into h from public.ssong_keys k where k.label = 'vercel' and k.active limit 1;
  if h is null then return new; end if;
  begin
    perform net.http_post(
      url := 'https://ssong-bot.vercel.app/notify',
      body := jsonb_build_object(
        'kind', 'doc_send', 'id', new.id, 'company', new.company_name, 'sendKind', new.send_kind,
        'docName', new.doc_name, 'status', new.status, 'sentDate', new.sent_date,
        'trackingNo', new.tracking_no, 'statusNote', new.status_note, 'viaSsong', via_ssong),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-ssong-notify', h),
      timeout_milliseconds := 5000);
  exception when others then
    null; -- 알림이 실패해도 발송요청 저장은 그대로 간다
  end;
  return new;
end $$;

revoke all on function public.ssong_notify_doc_send() from public, anon, authenticated;
