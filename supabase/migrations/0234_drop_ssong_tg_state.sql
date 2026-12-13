-- 0234: 0203 텔레그램 대화 상태(ssong_tg_*)를 지운다 — JAYTAX·쏭비서 코드 분리 2단계(2026-12-13)
--
-- 텔레그램 봇은 ssong-bot 으로 옮겼고, 그쪽은 자기 저장소(Upstash Redis)에 한 번만 처리·짧은 기억을 둔다.
-- jaytax-ssong-mcp 에서 이 함수들을 부르던 코드가 빠진 뒤에(배포 뒤) 적용한다.
-- 담긴 것은 하루짜리 처리 표시와 30분짜리 대화 기억뿐이라 옮기지 않고 버린다.

drop function if exists public.ssong_tg_claim(text);
drop function if exists public.ssong_tg_recall(text);
drop function if exists public.ssong_tg_remember(text, jsonb, boolean);
drop table if exists public.ssong_tg_seen;
drop table if exists public.ssong_tg_memory;
