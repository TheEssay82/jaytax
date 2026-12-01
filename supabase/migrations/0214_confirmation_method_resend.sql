-- 0214 조회서 — 조회방식(전자·우편·FAX) · 2차 발송(재발송) 칸 (사용자 2026-12-01 기말 전 점검).
--
-- ① 조회방식: is_electronic(참/거짓)만으로는 FAX 조회를 나타낼 수 없어, FAX 도 우편으로 취급되어 등기번호 없이는
--    발송 처리가 안 됐다(현대캐피탈 「Fax만 이용가능」). method 칸을 더하고 is_electronic 은 method='전자' 와 맞춰 둔다.
-- ② 재발송: 반송 뒤 다시 보내려면 「발송 취소」를 해야 했고 그때 1차 반송 기록이 지워졌다. 1차 반송을 first_* 에 옮겨 두고
--    resent_* 에 2차 발송을 적는다.
alter table public.confirmation_items
  add column if not exists method              text,
  add column if not exists resent              boolean not null default false,
  add column if not exists resent_date         date,
  add column if not exists resent_tracking_no  text,
  add column if not exists first_return_date   date,
  add column if not exists first_return_reason text;

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'confirmation_items_method_check') then
    alter table public.confirmation_items
      add constraint confirmation_items_method_check check (method is null or method in ('전자', '우편', 'FAX'));
  end if;
end $$;

-- 있는 행 채우기 — 전자조회면 전자, 주소·비고에 FAX 가 적힌 것은 FAX, 나머지 우편.
-- 등록완료로 잠긴 조회서도 있으므로 잠금 트리거를 잠시 끈다(명세 값은 바꾸지 않고 method 만 채운다).
alter table public.confirmation_items disable trigger trg_confirm_item_guard;
update public.confirmation_items
   set method = case when is_electronic then '전자'
                     when coalesce(address, '') ~* 'fax|팩스' or coalesce(note, '') ~* 'fax\s*조회|팩스\s*조회' then 'FAX'
                     else '우편' end
 where method is null;
alter table public.confirmation_items enable trigger trg_confirm_item_guard;

-- 잠금 — 조회방식도 명세다(등록완료면 못 바꾼다). 재발송 칸은 발송·회수 처리처럼 언제나 허용.
create or replace function public.confirm_item_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_conf uuid := coalesce(new.confirmation_id, old.confirmation_id);
  v_status text;
begin
  select status into v_status from public.confirmations where id = v_conf;
  if v_status is distinct from '등록완료' then
    if TG_OP = 'DELETE' then return old; else return new; end if;
  end if;

  if TG_OP = 'INSERT' then
    raise exception '등록완료된 조회서에는 조회처를 추가할 수 없습니다. 먼저 ‘작성중’으로 되돌리세요.';
  elsif TG_OP = 'DELETE' then
    raise exception '등록완료된 조회서의 조회처는 삭제할 수 없습니다. 먼저 ‘작성중’으로 되돌리세요.';
  end if;

  if new.kind is distinct from old.kind
     or new.institution is distinct from old.institution
     or new.is_electronic is distinct from old.is_electronic
     or new.method is distinct from old.method
     or new.address is distinct from old.address
     or new.postal_code is distinct from old.postal_code
     or new.phone is distinct from old.phone
     or new.dept is distinct from old.dept
     or new.contact_name is distinct from old.contact_name
     or new.contact_title is distinct from old.contact_title then
    raise exception '등록완료된 조회서의 조회처 명세는 수정할 수 없습니다. 먼저 ‘작성중’으로 되돌리세요.';
  end if;
  return new;
end; $$;

-- 변경이력 요약 — 재발송·조회방식도 적는다.
create or replace function public.confirm_item_summary(o jsonb, n jsonb, op text)
returns text language plpgsql immutable as $$
declare
  inst text := coalesce(n->>'institution', o->>'institution', '(미상)');
  parts text[] := '{}';
  ob boolean; nb boolean;
begin
  if op = 'INSERT' then return '조회처 추가: ' || inst; end if;
  if op = 'DELETE' then return '조회처 삭제: ' || inst; end if;

  ob := coalesce((o->>'sent')::boolean, false);
  nb := coalesce((n->>'sent')::boolean, false);
  if ob is distinct from nb then
    parts := parts || array[case when nb then '발송처리' else '발송취소' end];
  end if;
  if coalesce(o->>'sent_date','') is distinct from coalesce(n->>'sent_date','') then
    parts := parts || array['발송일 ' || coalesce(nullif(o->>'sent_date',''),'—') || ' → ' || coalesce(nullif(n->>'sent_date',''),'—')];
  end if;
  if coalesce(o->>'tracking_no','') is distinct from coalesce(n->>'tracking_no','') then
    parts := parts || array['등기번호 ' || coalesce(nullif(o->>'tracking_no',''),'—') || ' → ' || coalesce(nullif(n->>'tracking_no',''),'—')];
  end if;
  ob := coalesce((o->>'resent')::boolean, false);
  nb := coalesce((n->>'resent')::boolean, false);
  if ob is distinct from nb then
    parts := parts || array[case when nb then '재발송' || coalesce(' ' || nullif(n->>'resent_date',''), '') else '재발송 취소' end];
  elsif coalesce(o->>'resent_date','') is distinct from coalesce(n->>'resent_date','')
     or coalesce(o->>'resent_tracking_no','') is distinct from coalesce(n->>'resent_tracking_no','') then
    parts := parts || array['재발송 정보 수정'];
  end if;
  if coalesce(o->>'collect_status','') is distinct from coalesce(n->>'collect_status','') then
    parts := parts || array['회수 ' || coalesce(nullif(o->>'collect_status',''),'미처리') || ' → ' || coalesce(nullif(n->>'collect_status',''),'미처리')];
  end if;
  if coalesce(o->>'return_reason','') is distinct from coalesce(n->>'return_reason','') then
    parts := parts || array['반송사유: ' || coalesce(nullif(n->>'return_reason',''),'(삭제)')];
  end if;
  if coalesce(o->>'institution','') is distinct from coalesce(n->>'institution','') then
    parts := parts || array['기관명 ' || coalesce(nullif(o->>'institution',''),'—') || ' → ' || coalesce(nullif(n->>'institution',''),'—')];
  end if;
  if coalesce(o->>'method','') is distinct from coalesce(n->>'method','') and coalesce(o->>'method','') <> '' then
    parts := parts || array['조회방식 ' || coalesce(nullif(o->>'method',''),'—') || ' → ' || coalesce(nullif(n->>'method',''),'—')];
  end if;
  if coalesce(o->>'kind','') is distinct from coalesce(n->>'kind','')
     or coalesce(o->>'is_electronic','') is distinct from coalesce(n->>'is_electronic','')
     or coalesce(o->>'address','') is distinct from coalesce(n->>'address','')
     or coalesce(o->>'phone','') is distinct from coalesce(n->>'phone','')
     or coalesce(o->>'contact_name','') is distinct from coalesce(n->>'contact_name','')
     or coalesce(o->>'note','') is distinct from coalesce(n->>'note','') then
    parts := parts || array['명세 수정'];
  end if;

  if array_length(parts, 1) is null then return null; end if;
  return inst || ' — ' || array_to_string(parts, ', ');
end; $$;
