-- 0247: 결산지원 방 알림 메일 — 자동 발송 끔(2026-12-22 대표님 결정: 결재 뒤에만 보낸다).
-- 결재 방식이 정해질 때까지 0246 의 트리거만 뗀다. 칸(notify_emails) · 함수(pa-mail) · 토큰은 남긴다.
drop trigger if exists notifications_pa_mail on public.notifications;
