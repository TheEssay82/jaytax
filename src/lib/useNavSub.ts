// 화면 안 위치를 뒤로가기 기록과 주소에 남긴다(사용자 2026-12-06 「뒤로가기가 직전 화면이 아니라 이전 메뉴로 간다」).
//
// 메뉴(탭) 이동은 AppShell 이 `?tab=` 로 기록한다. 화면 안에서 거래처를 고르거나 단계를 옮기는 것은
// 화면마다 이 훅으로 `?tab=gwp&gwp=…` 처럼 덧붙인다 — 뒤로가기가 그 화면 안 직전 위치로 가고, 주소를 보내면 같은 자리가 열린다.
//
// 쓰는 법: const nav = useNavSub('gwp', 'gwp', value, apply)
//   · value — 지금 위치를 한 줄 글자로(없으면 null). 바뀔 때마다 주소에 적는다.
//   · 사람이 누른 이동 직전에 nav.mark() — 그 변경은 기록을 한 칸 쌓는다(push). 표시 없이 바뀐 것(자동 선택 등)은 덮어쓴다(replace).
//   · apply(v) — 뒤로/앞으로 가기로 돌아온 위치를 화면에 되살린다. 되살리는 중 잠깐 거치는 상태는 주소에 적지 않는다.
//   · 처음 값은 readNavSub(key) 로 — 주소로 들어온 위치에서 시작한다.
import { useEffect, useRef } from 'react';
import { unsavedLabels } from './unsaved';
import { noteHref } from './tabHrefs';

export function readNavSub(key: string): string | null {
  return new URLSearchParams(window.location.search).get(key);
}

function urlTab(): string {
  return new URLSearchParams(window.location.search).get('tab') || 'home';
}

/** 주소의 key 값만 바꾼 href */
export function hrefWithSub(href: string, key: string, value: string | null): string {
  const u = new URL(href);
  if (value == null) u.searchParams.delete(key);
  else u.searchParams.set(key, value);
  return u.pathname + u.search + u.hash;
}

export function useNavSub(tab: string, key: string, value: string | null, apply: (v: string | null) => void) {
  const pushNext = useRef(false);
  /** 되살리는 중인 위치 — 화면이 그 값에 닿을 때까지 주소를 건드리지 않는다. undefined 면 되살리는 중이 아님. */
  const target = useRef<string | null | undefined>(readNavSub(key));
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    if (urlTab() !== tab) return;                       // 아직 다른 메뉴의 주소 — 메뉴 이동 기록은 AppShell 몫
    if (target.current !== undefined) {
      if (value === target.current) target.current = undefined;
      return;
    }
    const href = hrefWithSub(window.location.href, key, value);
    const here = window.location.pathname + window.location.search + window.location.hash;
    if (href === here) { pushNext.current = false; return; }
    if (pushNext.current) history.pushState(history.state, '', href);
    else history.replaceState(history.state, '', href);
    noteHref();   // 탭을 옮겼다 돌아올 때 이 주소로(앱 안 탭 줄)
    pushNext.current = false;
  }, [tab, key, value]);

  useEffect(() => {
    const onPop = () => {
      if (urlTab() !== tab) return;                     // 다른 메뉴로 돌아감 — AppShell 이 화면을 바꾼다
      const v = readNavSub(key);
      if (v === valueRef.current) return;
      // 고치던 폼이 있으면 묻는다 — 그만두면 주소를 지금 위치로 되돌려 한 칸 다시 쌓는다(앞으로 가기 기록은 사라짐).
      const pending = unsavedLabels(tab);
      if (pending.length && !confirm(`저장하지 않은 것이 있습니다 — ${pending.join(' · ')}.
뒤로 가면 사라집니다. 그래도 갈까요?`)) {
        history.pushState(history.state, '', hrefWithSub(window.location.href, key, valueRef.current));
        noteHref();
        return;
      }
      target.current = v;
      applyRef.current(v);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [tab, key]);

  return {
    /** 사람이 누른 이동 — 다음 변경을 기록에 한 칸 쌓는다. */
    mark() { pushNext.current = true; target.current = undefined; },
  };
}
