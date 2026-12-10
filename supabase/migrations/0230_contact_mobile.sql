-- 0230 거래처담당자 휴대전화 칸 — 「연락처」 한 칸을 일반전화(phone)·휴대전화(mobile) 두 칸으로
--
-- 증상(2026-12-10): 발송요청 대기 화면에 담당자 회사 대표번호(02-…)가 나와 퀵 기사가 담당자에게
--       바로 닿지 못한다. 담당자 칸이 하나뿐이라 둘 중 하나만 적을 수 있었다.
-- 결정: phone = 일반전화, mobile = 휴대전화. 발송요청은 휴대전화를 먼저 담고, 요청자가 일반전화로 바꿀 수 있다.
--       (발송요청 doc_send_requests.phone 은 그대로 「이 건에 쓸 번호」 스냅샷 한 칸.)
--
-- 기존 자료(2026-12-10 실측 223건 중 199건이 010 번호): 휴대번호만 적힌 칸은 통째로 mobile 로 옮기고
-- (「(업무폰)」 같은 메모도 함께), 일반번호와 휴대번호가 같이 적힌 칸은 휴대번호만 뽑아 mobile 에 담는다.

alter table public.biz_contact  add column if not exists mobile text;
alter table public.doc_contacts add column if not exists mobile text;
comment on column public.biz_contact.phone  is '일반전화(회사·직통). 휴대전화는 mobile.';
comment on column public.biz_contact.mobile is '휴대전화. 문서발송 요청은 이 번호를 먼저 쓴다(0230).';

-- 동기화(0141)에 mobile 을 싣는다 — 나머지는 0141 그대로.
create or replace function public.biz_alias_sync_contact(p_contact uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  c        record;
  v_client uuid;
  v_id     uuid;
begin
  select * into c from public.biz_contact where id = p_contact;
  if not found then return null; end if;
  v_client := public.biz_alias_sync_entity(c.entity_id);
  if v_client is null then return null; end if;

  select id into v_id from public.doc_contacts where biz_contact_id = p_contact;
  if v_id is null then
    insert into public.doc_contacts(client_id, contact_name, honorific, position, phone, mobile, email, address, note, biz_contact_id)
      values (v_client, c.contact_name, coalesce(nullif(c.honorific, ''), '님'), c.position,
              c.phone, c.mobile, c.email, c.address, c.note, p_contact)
      returning id into v_id;
  else
    update public.doc_contacts
       set client_id    = v_client,
           contact_name = c.contact_name,
           honorific    = coalesce(nullif(c.honorific, ''), '님'),
           position     = c.position,
           phone        = c.phone,
           mobile       = c.mobile,
           email        = c.email,
           address      = c.address,
           note         = c.note
     where id = v_id;
  end if;
  return v_id;
end $$;

-- 기존 자료 나누기 (트리거가 doc_contacts 까지 따라 맞춘다)
with s as (
  select id, phone,
         substring(phone from '01[016789][-. ]?[0-9]{3,4}[-. ]?[0-9]{4}') as mob,
         phone ~ '(^|[^0-9])0(2|[3-6][0-9]|70|50[0-9]?)[-. )]?[0-9]{3,4}[-. ]?[0-9]{4}' as has_tel
    from public.biz_contact
   where coalesce(mobile, '') = ''
     and phone ~ '01[016789][-. ]?[0-9]{3,4}[-. ]?[0-9]{4}'
)
update public.biz_contact b
   set mobile = case when s.has_tel then s.mob else btrim(s.phone) end,
       phone  = case when s.has_tel then b.phone else null end
  from s
 where b.id = s.id;

-- 쏭비서 수신자 검색 — 전화 있음/없음에 휴대전화도 친다(나머지는 0200 그대로).
create or replace function public.ssong_search_contacts(p_q text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb; q text := btrim(coalesce(p_q, ''));
begin
  perform public.ssong_require();
  if length(q) < 1 then raise exception '검색어가 필요합니다'; end if;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v from (
    select dc.id as "clientId", dc.company_name as "companyName", dc.accountant, dc.entity_id as "entityId",
           (select coalesce(jsonb_agg(jsonb_build_object(
                    'contactId', c.id, 'name', c.contact_name, 'position', c.position, 'honorific', c.honorific,
                    'hasAddress', coalesce(btrim(c.address), '') <> '',
                    'hasPhone', coalesce(btrim(c.mobile), '') <> '' or coalesce(btrim(c.phone), '') <> '')
                    order by c.contact_name), '[]'::jsonb)
              from public.doc_contacts c where c.client_id = dc.id) as contacts
      from public.doc_clients dc
     where dc.company_name ilike '%' || q || '%'
        or exists (select 1 from public.doc_contacts c where c.client_id = dc.id and c.contact_name ilike '%' || q || '%')
     order by dc.company_name
     limit 20
  ) x;
  perform public.ssong_log('ssong_read', 'doc_contacts', null, null, 'search_contacts', jsonb_build_object('q', q, 'n', jsonb_array_length(v)));
  return v;
end $$;
