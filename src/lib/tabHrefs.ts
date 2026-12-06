// 탭마다 마지막 주소(앱 안 탭 줄, 2026-12-06).
//
// 탭을 옮겼다 돌아오면 화면은 그대로 남아 있다(숨겨 둘 뿐). 주소도 그 화면이 마지막에 적은 것
// (`?tab=gwp&gwp=…`)으로 돌려놓아야 뒤로가기·주소 복사가 화면과 맞는다. 그래서 주소를 쓰는 곳
// (AppShell · useNavSub)이 쓸 때마다 여기에 적는다.
const map = new Map<string, string>();

function tabOf(search: string): string {
  return new URLSearchParams(search).get('tab') || 'home';
}

/** 지금 주소를 그 탭의 마지막 주소로 적는다. */
export function noteHref(): void {
  map.set(tabOf(window.location.search), window.location.pathname + window.location.search + window.location.hash);
}
/** 그 탭의 마지막 주소(없으면 undefined). */
export function hrefOf(tab: string): string | undefined {
  return map.get(tab);
}
/** 탭을 닫거나 처음부터 다시 열 때 — 다음엔 화면 처음 주소로. */
export function forgetHref(tab: string): void {
  map.delete(tab);
}
