-- 0246: 결산지원 방 — 회사 담당자에게 알림 메일(2026-12-22 대표님 결정).
--
-- 대표님이 정한 것:
--   · 보내는 계정 = 인덕 네이버웍스 메일(SMTP). 계정 · 앱 비밀번호는 Edge 함수 Secrets(SMTP_USER · SMTP_PASS)에 대표님이 넣는다.
--   · 받는 주소 = 방마다 「알림 받을 메일」 칸(pa_room.notify_emails) — 인덕이 적는다. 비면 메일 안 감.
--   · 내용 = 알림 종류 + 방 주소만. 요청 항목 · 메모 글은 넣지 않는다(공시 전 자료).
--
-- 길: notifications AFTER INSERT(회사 담당자에게 가는 pa_supplement · pa_msg · pa_notice)
--     → pg_net → Edge 함수 pa-mail(머리 x-pa-mail = pa_mail_secret.token) → 웍스 SMTP.
-- 한 방에 회사 계정이 여럿이면 알림은 사람 수만큼 생기지만 메일은 한 통(같은 거래의 같은 건은 첫 줄만).
-- 10분 안에 같은 방에 또 생기면 메일은 건너뛴다(🔔 알림은 그대로) — 메일 내용이 「새 알림이 있습니다」뿐이라 한 통이면 충분.

alter table public.pa_room add column if not exists notify_emails text[] not null default '{}';
alter table public.pa_room add column if not exists mail_sent_at timestamptz;

create table if not exists public.pa_mail_secret (
  id    int primary key default 1 check (id = 1),
  token text not null default encode(extensions.gen_random_bytes(24), 'hex')
);
alter table public.pa_mail_secret enable row level security;   -- 정책 없음: 서버(정의자 함수 · service role)만 읽는다
insert into public.pa_mail_secret (id) values (1) on conflict (id) do nothing;
revoke all on public.pa_mail_secret from anon, authenticated;

create or replace function public.pa_mail_notify() returns trigger
language plpgsql security definer set search_path = public as $$
declare rk text; r public.pa_room; tok text;
begin
  begin
    if not exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'client_user') then return new; end if;
    -- 같은 거래에서 같은 건으로 먼저 생긴 회사 알림이 있으면(회사 계정 여럿) 메일은 그쪽에서 한 번만.
    if exists (select 1 from public.notifications n join public.profiles p on p.id = n.user_id and p.role = 'client_user'
               where n.kind = new.kind and n.entity_id is not distinct from new.entity_id
                 and n.created_at = new.created_at and n.id < new.id) then return new; end if;
    rk := case when new.kind = 'pa_notice' then (select x.room_key from public.pa_notice x where x.id = new.entity_id)
               else (select x.room_key from public.pa_request x where x.id = new.entity_id) end;
    if rk is null then return new; end if;
    select * into r from public.pa_room where key = rk for update;
    if coalesce(array_length(r.notify_emails, 1), 0) = 0 then return new; end if;
    if r.mail_sent_at is not null and r.mail_sent_at > now() - interval '10 minutes' then return new; end if;
    update public.pa_room set mail_sent_at = now() where key = rk;
    select s.token into tok from public.pa_mail_secret s where s.id = 1;
    perform net.http_post(
      url := 'https://rboqmlwwwgrntasftwki.supabase.co/functions/v1/pa-mail',
      body := jsonb_build_object('roomKey', rk, 'kind', new.kind),
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-pa-mail', tok),
      timeout_milliseconds := 10000);
  exception when others then
    null; -- 메일이 실패해도 알림 · 인덕 작업은 그대로 간다
  end;
  return new;
end $$;

revoke all on function public.pa_mail_notify() from public, anon, authenticated;

drop trigger if exists notifications_pa_mail on public.notifications;
create trigger notifications_pa_mail after insert on public.notifications
  for each row when (new.kind in ('pa_supplement', 'pa_msg', 'pa_notice'))
  execute function public.pa_mail_notify();
