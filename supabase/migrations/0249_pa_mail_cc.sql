-- 0249: 결산지원 방 알림 메일 — 받는 사람 · 참조 나누기(2026-12-22 대표님 요청).
-- 넵튠처럼 「받는 사람 1명 + 참조 여럿(회사 · 인덕)」으로 보내야 하는 곳이 있다.
-- 봉투 열쇠(recipient_key) = 받는 사람 ',' … '|' 참조 ',' … — 받는 사람 · 참조가 둘 다 같아야 한 통으로 합친다.
-- 참조만 있고 받는 사람이 없으면 보내지 않는다(받는 사람이 기준).

alter table public.pa_room add column if not exists notify_cc text[] not null default '{}';
alter table public.pa_mail_item add column if not exists cc text[] not null default '{}';

create or replace function public.pa_mail_collect() returns trigger
language plpgsql security definer set search_path = public as $$
declare rk text; r public.pa_room; v_emails text[]; v_cc text[]; v_key text; v_pend uuid;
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
    select coalesce(array_agg(distinct lower(btrim(e)) order by lower(btrim(e))), '{}') into v_cc
      from unnest(r.notify_cc) e where btrim(e) <> '' and lower(btrim(e)) <> all (v_emails);
    v_key := array_to_string(v_emails, ',') || case when cardinality(v_cc) > 0 then '|' || array_to_string(v_cc, ',') else '' end;
    select q.id into v_pend from public.ssong_requests q
     where q.kind = 'pa_mail' and q.status = '대기' and q.payload ->> 'recipientKey' = v_key
     order by q.submitted_at limit 1;
    insert into public.pa_mail_item (recipient_key, emails, cc, room_key, kind, detail, notification_id, request_id)
    values (v_key, v_emails, v_cc, rk, new.kind, left(new.body, 300), new.id, v_pend);
    if v_pend is not null then perform public.pa_mail_refresh(v_pend); end if;
  exception when others then
    null; -- 메일 봉투가 실패해도 알림 · 인덕 작업은 그대로
  end;
  return new;
end $$;

create or replace function public.pa_mail_refresh(p_req uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_items jsonb; v_rooms jsonb; v_counts jsonb; v_n int; v_names text; v_emails text[]; v_cc text[]; v_key text;
begin
  select count(*), min(i.recipient_key) into v_n, v_key from public.pa_mail_item i where i.request_id = p_req;
  if v_n = 0 then return; end if;
  select i.emails, i.cc into v_emails, v_cc from public.pa_mail_item i where i.request_id = p_req order by i.created_at limit 1;
  select jsonb_agg(jsonb_build_object('kind', i.kind, 'detail', i.detail, 'roomKey', i.room_key, 'at', i.created_at) order by i.created_at)
    into v_items from public.pa_mail_item i where i.request_id = p_req;
  select jsonb_agg(jsonb_build_object('key', r.key, 'name', format('%s FY%s %s · %s', r.name, r.fy, r.period, r.scope)) order by r.scope, r.key),
         string_agg(distinct r.name, ', ')
    into v_rooms, v_names
    from public.pa_room r where r.key in (select distinct room_key from public.pa_mail_item where request_id = p_req);
  select jsonb_object_agg(k, c) into v_counts from (select i.kind k, count(*) c from public.pa_mail_item i where i.request_id = p_req group by i.kind) t;
  update public.ssong_requests
     set title = format('%s 담당자 메일 — 알림 %s건', v_names, v_n),
         payload = jsonb_build_object('recipientKey', v_key, 'emails', to_jsonb(v_emails), 'cc', to_jsonb(coalesce(v_cc, '{}')),
                                      'rooms', v_rooms, 'counts', v_counts, 'items', v_items)
   where id = p_req and status = '대기';
end $$;

revoke all on function public.pa_mail_refresh(uuid), public.pa_mail_collect() from public, anon, authenticated;
