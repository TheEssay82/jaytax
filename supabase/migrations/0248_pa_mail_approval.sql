-- 0248: 결산지원 방 알림 메일 — 대표님 결재 뒤에만, 정해진 시각에 묶어서(2026-12-22 대표님 결정).
--
-- 대표님이 정한 것:
--   · 자동 발송 안 함 — 쏭비서 결재함에 「결산지원 방 메일」 결재를 올리고, 대표님이 승인해야 한 통 나간다.
--   · 하루 두 번(11시 · 16시, 주말 · 공휴일도) 모인 것이 있으면 결재를 올린다.
--   · 결재가 나기 전에 또 생기면 같은 결재 건에 더한다(새 결재 · 새 텔레그램 없음) → 결국 메일 한 통.
--   · 봉투 = 받는 사람(방의 「알림 메일」 주소 묶음)마다 한 장. 같은 사람에게 가는 별도 · 연결 방은 합친다.
--   · 결재는 대표님(최고관리자)만 — 결재함 기존 규칙(ssong_is_approver).
--   · 메일 내용 = 알림 건수 · 종류 + 방 주소. 결재 화면(인덕 내부)에는 무슨 일인지까지 보인다.
--
-- 길: notifications(회사에게 가는 보완 요청 · 인덕 메모 · 공지) → pa_mail_item 에 적기
--     → pg_cron 11 · 16시 pa_mail_batch() → ssong_requests(kind 'pa_mail') + 🔔(기존 트리거) + 텔레그램(/notify kind 'request')
--     → 대표님 승인 → 앱이 Edge 함수 pa-mail({requestId}, 대표님 로그인) 호출 → 웍스 SMTP 한 통 → 항목 sent_at.
-- 반려하면 메일 없이 닫힌다(회사 화면 🔔 은 그대로).

-- 0246 의 「방 단위 즉시 발송」 잔재를 걷는다(0247 에서 트리거는 이미 뗌).
drop trigger if exists notifications_pa_mail on public.notifications;
drop function if exists public.pa_mail_notify();
drop table if exists public.pa_mail_secret;
alter table public.pa_room drop column if exists mail_sent_at;

-- ── 결재함 종류 더하기 ─────────────────────────────────
alter table public.ssong_requests drop constraint if exists ssong_requests_kind_check;
alter table public.ssong_requests add constraint ssong_requests_kind_check
  check (kind in ('sales_contract', 'doc_send', 'invoice_request', 'pa_mail'));

create or replace function public.ssong_finish(p_id uuid, p_created_table text, p_created_ids uuid[], p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare r public.ssong_requests; v_name text;
begin
  if not public.ssong_is_approver() then raise exception '결재 권한이 없습니다'; end if;
  if p_created_table not in ('biz_sales_contract', 'doc_send_requests', 'biz_invoice_request', 'pa_mail_item') then raise exception '알 수 없는 표: %', p_created_table; end if;
  select p.name into v_name from public.profiles p where p.id = auth.uid();
  update public.ssong_requests
     set status = '승인', decided_by = auth.uid(), decided_by_name = v_name, decided_at = now(),
         decision_note = nullif(btrim(coalesce(p_note, '')), ''),
         created_table = p_created_table, created_ids = p_created_ids, last_error = null
   where id = p_id and status = '처리중'
  returning * into r;
  if r.id is null then raise exception '처리중인 결재가 아닙니다'; end if;
  perform public.log_access('ssong_approve', p_created_table, null, r.title, null,
                            jsonb_build_object('request_id', p_id, 'created_ids', p_created_ids));
end $$;

create or replace function public.ssong_requests_notify()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from public.profiles where role = 'superuser' loop
    perform public.notify_user(r.id, 'ssong_new',
      case new.kind when 'pa_mail' then '결산지원 방 메일 결재' else '쏭비서 결재 요청' end,
      case new.kind when 'sales_contract' then '매출계약 등록 — ' when 'invoice_request' then '세금계산서 발행의뢰 — '
                    when 'pa_mail' then '' else '문서발송 의뢰 — ' end || new.title,
      'ssong-inbox', new.id);
  end loop;
  return new;
end $$;

-- ── 봉투에 넣을 항목 ───────────────────────────────────
create table if not exists public.pa_mail_item (
  id              uuid primary key default gen_random_uuid(),
  recipient_key   text not null,                 -- 받는 주소 묶음(소문자 · 정렬 · 쉼표) = 봉투
  emails          text[] not null,
  room_key        text not null references public.pa_room (key) on delete cascade,
  kind            text not null check (kind in ('pa_supplement', 'pa_msg', 'pa_notice')),
  detail          text,                          -- 결재 화면용(인덕 내부) — 메일에는 넣지 않는다
  notification_id bigint,
  request_id      uuid references public.ssong_requests (id) on delete set null,  -- 붙은 결재
  sent_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index if not exists pa_mail_item_open_idx on public.pa_mail_item (recipient_key) where request_id is null;
create index if not exists pa_mail_item_req_idx on public.pa_mail_item (request_id);
alter table public.pa_mail_item enable row level security;
drop policy if exists pa_mail_item_sel on public.pa_mail_item;
create policy pa_mail_item_sel on public.pa_mail_item for select to authenticated
  using (coalesce((select role = 'superuser' from public.profiles where id = auth.uid()), false));
revoke insert, update, delete on public.pa_mail_item from public, anon, authenticated;

-- 결재 건의 제목 · 내용을 붙은 항목으로 다시 쓴다(대기 중일 때만).
create or replace function public.pa_mail_refresh(p_req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_items jsonb; v_rooms jsonb; v_counts jsonb; v_n int; v_names text; v_emails text[]; v_key text;
begin
  select count(*), min(i.recipient_key) into v_n, v_key from public.pa_mail_item i where i.request_id = p_req;
  if v_n = 0 then return; end if;
  select i.emails into v_emails from public.pa_mail_item i where i.request_id = p_req order by i.created_at limit 1;
  select jsonb_agg(jsonb_build_object('kind', i.kind, 'detail', i.detail, 'roomKey', i.room_key, 'at', i.created_at) order by i.created_at)
    into v_items from public.pa_mail_item i where i.request_id = p_req;
  select jsonb_agg(jsonb_build_object('key', r.key, 'name', format('%s FY%s %s · %s', r.name, r.fy, r.period, r.scope)) order by r.scope, r.key),
         string_agg(distinct r.name, ', ')
    into v_rooms, v_names
    from public.pa_room r where r.key in (select distinct room_key from public.pa_mail_item where request_id = p_req);
  select jsonb_object_agg(k, c) into v_counts from (select i.kind k, count(*) c from public.pa_mail_item i where i.request_id = p_req group by i.kind) t;
  update public.ssong_requests
     set title = format('%s 담당자 메일 — 알림 %s건', v_names, v_n),
         payload = jsonb_build_object('recipientKey', v_key, 'emails', to_jsonb(v_emails), 'rooms', v_rooms, 'counts', v_counts, 'items', v_items)
   where id = p_req and status = '대기';
end $$;

-- 회사에게 가는 알림이 생기면 항목으로 적는다. 대기 중인 결재가 있으면 바로 거기에 더한다.
create or replace function public.pa_mail_collect() returns trigger
language plpgsql security definer set search_path = public as $$
declare rk text; r public.pa_room; v_emails text[]; v_key text; v_pend uuid;
begin
  begin
    if not exists (select 1 from public.profiles p where p.id = new.user_id and p.role = 'client_user') then return new; end if;
    -- 회사 계정이 여럿이면 알림은 사람 수만큼 — 항목은 한 번만.
    if exists (select 1 from public.notifications n join public.profiles p on p.id = n.user_id and p.role = 'client_user'
               where n.kind = new.kind and n.entity_id is not distinct from new.entity_id
                 and n.created_at = new.created_at and n.id < new.id) then return new; end if;
    rk := case when new.kind = 'pa_notice' then (select x.room_key from public.pa_notice x where x.id = new.entity_id)
               else (select x.room_key from public.pa_request x where x.id = new.entity_id) end;
    if rk is null then return new; end if;
    select * into r from public.pa_room where key = rk;
    select array_agg(distinct lower(btrim(e)) order by lower(btrim(e))) into v_emails
      from unnest(r.notify_emails) e where btrim(e) <> '';
    if coalesce(array_length(v_emails, 1), 0) = 0 then return new; end if;
    v_key := array_to_string(v_emails, ',');
    select q.id into v_pend from public.ssong_requests q
     where q.kind = 'pa_mail' and q.status = '대기' and q.payload ->> 'recipientKey' = v_key
     order by q.submitted_at limit 1;
    insert into public.pa_mail_item (recipient_key, emails, room_key, kind, detail, notification_id, request_id)
    values (v_key, v_emails, rk, new.kind, left(new.body, 300), new.id, v_pend);
    if v_pend is not null then perform public.pa_mail_refresh(v_pend); end if;
  exception when others then
    null; -- 메일 봉투가 실패해도 알림 · 인덕 작업은 그대로
  end;
  return new;
end $$;

drop trigger if exists notifications_pa_mail_collect on public.notifications;
create trigger notifications_pa_mail_collect after insert on public.notifications
  for each row when (new.kind in ('pa_supplement', 'pa_msg', 'pa_notice'))
  execute function public.pa_mail_collect();

-- 정해진 시각 — 봉투마다 대기 결재가 있으면 거기 붙이고, 없으면 새 결재를 올린다(🔔 + 텔레그램).
create or replace function public.pa_mail_batch() returns int
language plpgsql security definer set search_path = public as $$
declare k record; v_pend uuid; v_new int := 0; h text; q public.ssong_requests;
begin
  select s.key_hash into h from public.ssong_keys s where s.label = 'vercel' and s.active limit 1;
  for k in select distinct i.recipient_key from public.pa_mail_item i where i.request_id is null and i.sent_at is null loop
    select r.id into v_pend from public.ssong_requests r
     where r.kind = 'pa_mail' and r.status = '대기' and r.payload ->> 'recipientKey' = k.recipient_key
     order by r.submitted_at limit 1;
    if v_pend is null then
      insert into public.ssong_requests (kind, title, payload, reason, submitted_via)
      values ('pa_mail', '결산지원 방 메일', jsonb_build_object('recipientKey', k.recipient_key),
              '결산지원 방 — 회사에 알릴 일이 모였습니다. 승인하면 「새 알림 n건 + 방 주소」 메일 한 통이 나갑니다.', 'jaytax')
      returning id into v_pend;
      v_new := v_new + 1;
      update public.pa_mail_item set request_id = v_pend where recipient_key = k.recipient_key and request_id is null and sent_at is null;
      perform public.pa_mail_refresh(v_pend);
      select * into q from public.ssong_requests where id = v_pend;
      if h is not null then
        begin
          perform net.http_post(
            url := 'https://ssong-bot.vercel.app/notify',
            body := jsonb_build_object('kind', 'request', 'id', q.id, 'requestKind', 'pa_mail', 'title', q.title, 'reason', q.reason),
            headers := jsonb_build_object('Content-Type', 'application/json', 'x-ssong-notify', h),
            timeout_milliseconds := 5000);
        exception when others then null;
        end;
      end if;
    else
      update public.pa_mail_item set request_id = v_pend where recipient_key = k.recipient_key and request_id is null and sent_at is null;
      perform public.pa_mail_refresh(v_pend);
    end if;
  end loop;
  return v_new;
end $$;

revoke all on function public.pa_mail_refresh(uuid), public.pa_mail_collect(), public.pa_mail_batch(),
  public.ssong_finish(uuid, text, uuid[], text), public.ssong_requests_notify() from public, anon, authenticated;
grant execute on function public.ssong_finish(uuid, text, uuid[], text) to authenticated;

-- 11시 · 16시(한국) 매일 = UTC 02 · 07시.
do $$ begin
  perform cron.unschedule('pa-mail-batch') where exists (select 1 from cron.job where jobname = 'pa-mail-batch');
  perform cron.schedule('pa-mail-batch', '0 2,7 * * *', 'select public.pa_mail_batch()');
end $$;
