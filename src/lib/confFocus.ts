// 다른 화면에서 📊 조회현황으로 건너갈 때 「어느 해 · 어느 회사」를 넘긴다(사용자 2026-12-07, 감사 진행 현황의 금융기관 칸).
//
// 조회현황은 앱 안 탭으로 살아 있을 수 있다(처음 그릴 때만 읽으면 두 번째부터 못 받는다).
// 그래서 창 저장소에 적고 알림을 쏜다 — 화면은 처음 그릴 때와 알림을 받을 때 한 번씩 꺼내 쓴다(꺼내면 지운다).
const KEY = 'jaytax.confFocus';
const EVT = 'jaytax:conf-focus';

export interface ConfFocus { year: number; company: string }

export function requestConfFocus(f: ConfFocus): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(f)); } catch { /* 저장 못 해도 화면만 옮긴다 */ }
  window.dispatchEvent(new Event(EVT));
}

export function takeConfFocus(): ConfFocus | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    const v = JSON.parse(raw) as Partial<ConfFocus>;
    return typeof v.year === 'number' && typeof v.company === 'string' ? { year: v.year, company: v.company } : null;
  } catch {
    return null;
  }
}

/** 알림 받기 — 떼는 함수를 돌려준다 */
export function onConfFocus(fn: () => void): () => void {
  window.addEventListener(EVT, fn);
  return () => window.removeEventListener(EVT, fn);
}
