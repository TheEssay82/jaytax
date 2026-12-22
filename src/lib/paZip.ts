// 결산지원 방 — 회사가 올린 파일을 한 번에 내려받는 압축 파일의 폴더 구조(2026-12-22 대표님 요청, 설계 §8 「900_PBC」 가안).
// 받은 압축을 Dropbox 900_PBC 에 푸는 것은 사람이 한다. 여기서는 「어느 파일을 어느 경로에」만 정한다(순수 함수 — 테스트).
//
//   <방이름>_FY2026_온기_별도_회사자료_20261222/
//     No.01 시산표(12월 말)/파일.xlsx
//     패키지/님블뉴런/파일.xlsx
//
// · 회사가 올린 파일만(by_side '회사') — 900_PBC 는 회사 제공 자료. 인덕이 올린 파일은 뺀다.
// · 같은 폴더에 같은 이름이 둘이면 뒤 것에 「 (2)」 를 붙인다(이른 것이 원래 이름).
import type { PaRequest, PaRoom } from './paApi';

export interface PaZipEntry { path: string; zipPath: string; size: number }

/** 폴더 · 파일 이름에 쓸 수 없는 글자를 바꾸고 길이를 줄인다. */
export function paSafeName(s: string, max = 60): string {
  const t = s.replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  return (t.length > max ? t.slice(0, max).trim() : t) || '_';
}

function withSuffix(name: string, n: number): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)} (${n})${name.slice(dot)}` : `${name} (${n})`;
}

export function paZipRoot(room: Pick<PaRoom, 'name' | 'fy' | 'period' | 'scope'>, today: string): string {
  return paSafeName(`${room.name}_FY${room.fy}_${room.period}_${room.scope}_회사자료_${today.replace(/-/g, '')}`, 100);
}

/** 요청 건들 → 압축 안 경로. 요청 번호 · 패키지 이름 순, 한 폴더 안은 올린 순. */
export function paZipEntries(requests: PaRequest[], root: string): PaZipEntry[] {
  const out: PaZipEntry[] = [];
  const sorted = [...requests].sort((a, b) => (a.kind === b.kind ? a.no - b.no : a.kind === 'req' ? -1 : 1));
  for (const r of sorted) {
    const files = r.files.filter((f) => f.bySide === '회사').sort((a, b) => a.at.localeCompare(b.at));
    if (files.length === 0) continue;
    const folder = r.kind === 'pkg'
      ? `패키지/${paSafeName(r.content)}`
      : paSafeName(`No.${String(r.no).padStart(2, '0')} ${r.content}`);
    const used = new Set<string>();
    for (const f of files) {
      const base = paSafeName(f.name, 120);
      let name = base;
      for (let n = 2; used.has(name.toLowerCase()); n += 1) name = withSuffix(base, n);
      used.add(name.toLowerCase());
      out.push({ path: f.path, zipPath: `${root}/${folder}/${name}`, size: f.size });
    }
  }
  return out;
}
