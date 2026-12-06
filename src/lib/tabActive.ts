// 앱 안 탭 줄(사용자 2026-12-06 「메뉴를 탭처럼 병렬로」) — 열어 둔 화면은 숨겨 둘 뿐 사라지지 않는다.
//
// 숨은 화면이 보이는 화면을 방해하면 안 된다: ESC·화살표 같은 전역 키, body 에 띄운 창(포털).
// 그래서 각 화면에 「지금 보이는가」를 알려 준다. 전역 키를 받거나 포털을 띄우는 곳은 이것을 보고 쉰다.
import { createContext, useContext } from 'react';

export const TabActiveContext = createContext(true);

/** 이 화면이 지금 보이는 탭인가(탭 줄 밖이면 늘 true). */
export function useTabActive(): boolean {
  return useContext(TabActiveContext);
}

/** 이 화면이 든 탭의 id(탭 줄 밖이면 ''). 「저장 안 한 것」을 탭별로 묻는 데 쓴다(unsaved.ts). */
export const TabIdContext = createContext('');
export function useTabId(): string {
  return useContext(TabIdContext);
}
