// 탭마다 마지막 주소(앱 안 탭 줄, 2026-12-06).
//
// 탭을 옮겼다 돌아오면 화면은 그대로 남아 있다(숨겨 둘 뿐). 주소도 그 화면이 마지막에 적은 것
// (`?tab=gwp&gwp=…`)으로 돌려놓아야 뒤로가기·주소 복사가 화면과 맞는다. 그래서 주소를 쓰는 곳
// (AppShell · useNavSub)이 쓸 때마다 여기에 적는다.
//
// 새로고침(F5) 뒤에도 뒤에 있던 탭이 보던 자리로 돌아오도록 탭 목록('jaytax.tabs')처럼
// 창 저장소(sessionStorage)에도 적어 둔다(v3.112.1). 창을 닫으면 함께 사라진다.
const KEY = 'jaytax.tabHrefs';

function load(): Map<string, string> {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '{}');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return new Map();
    // 같은 사이트 안 주소('/'로 시작, '//' 아님)만 받는다.
    return new Map(Object.entries(v as Record<string, unknown>)
      .filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].startsWith('/') && !e[1].startsWith('//')));
  } catch {
    return new Map();
  }
}
const map = load();

function save(): void {
  try { sessionStorage.setItem(KEY, JSON.stringify(Object.fromEntries(map))); } catch { /* 저장 못 해도 그만 */ }
}

function tabOf(search: string): string {
  return new URLSearchParams(search).get('tab') || 'home';
}

/** 지금 주소를 그 탭의 마지막 주소로 적는다. */
export function noteHref(): void {
  map.set(tabOf(window.location.search), window.location.pathname + window.location.search + window.location.hash);
  save();
}
/** 그 탭의 마지막 주소(없으면 undefined). */
export function hrefOf(tab: string): string | undefined {
  return map.get(tab);
}
/** 탭을 닫거나 처음부터 다시 열 때 — 다음엔 화면 처음 주소로. */
export function forgetHref(tab: string): void {
  if (map.delete(tab)) save();
}
/** 다른 사람이 로그인했을 때 — 앞사람이 보던 자리(거래처·작업 건 id)를 넘겨받지 않게 모두 지운다. */
export function clearTabHrefs(): void {
  map.clear();
  try { sessionStorage.removeItem(KEY); } catch { /* 무시 */ }
}
