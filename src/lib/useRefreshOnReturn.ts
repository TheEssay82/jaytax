// 여러 사람이 같이 보는 목록(발행요청·발행 처리·매출계약)은 열어 둔 사이 남이 바꾼다.
// 앱 안 탭 줄은 화면을 숨겨 둘 뿐 다시 불러오지 않으므로, 「다시 이 화면으로 돌아왔을 때」 조용히 새로 읽는다
// (2026-12-29 사용자 「매번 새로고침을 해야 하나요?」).
//
// 돌아왔다고 보는 때: 앱 안 탭을 바꿨다 돌아옴 · 브라우저 탭/창을 떠났다 돌아옴(visibilitychange·focus).
// 너무 잦지 않게 마지막으로 읽은 뒤 minGapMs 안에는 다시 읽지 않는다.
// refresh 는 「조용한」 것이어야 한다 — 로딩 화면을 띄우거나 고르던 칸·쓰던 양식을 지우면 안 된다.
import { useEffect, useRef } from 'react';
import { useTabActive } from './tabActive';

export function useRefreshOnReturn(refresh: () => void | Promise<void>, minGapMs = 15_000): void {
  const active = useTabActive();
  const fn = useRef(refresh);
  fn.current = refresh;
  const last = useRef(Date.now());
  const wasActive = useRef(active);

  useEffect(() => {
    const fire = () => {
      if (Date.now() - last.current < minGapMs) return;
      last.current = Date.now();
      void fn.current();
    };
    if (active && !wasActive.current) fire();
    wasActive.current = active;
    if (!active) return;
    const onVis = () => { if (document.visibilityState === 'visible') fire(); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('focus', fire);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('focus', fire);
    };
  }, [active, minGapMs]);
}
