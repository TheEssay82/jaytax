// Audit Lobby 올리기용 — 일반조서 워크북을 「섹션 묶음」 파일로 나눈다(사용자 2026-12-01).
//
// 실물(명진 FY2024·FY2025, 더그림 FY2025 의 AuditLobby_<연도> 폴더)은 조서별이 아니라 섹션별 4파일이다:
//   1000_감사계약(1000~1200).xlsx · 2000_위험평가(2000~2700).xlsx · 3000_위험대응(3000~3700).xlsx · 8000_감사종결(8100~8700).xlsx
// 명진 FY25 1000 파일 = 감사조서철 작성 및 보존 · 조서표지(공통사항) · 조서목록 · 1100 · 1200 — 번호 없는 앞 시트는 1000 에 든다.
// 번호 없는 시트가 중간에 있으면(「참고_중요성 벤치마크 사례 2700」·「특수관계자검토25」) 바로 앞 조서의 섹션을 따른다.
//
// 나눌 때: 다른 섹션 시트를 지우고(xlsxTransplant.removeSheets — 딸린 부품·정의된 이름까지),
// **지운 시트를 가리키던 수식은 값으로 굳힌다**(조서 머리의 회사명·작성자 = 조서표지·조서목록 링크가 #REF! 가 되지 않게).
// 같은 섹션 안의 수식은 그대로 살린다. 시트를 가리키던 입력 규칙·조건부 서식은 뺀다(엑셀 「복구」 방지).
import { strFromU8, strToU8 } from 'fflate';
import { sheetEntries, removeSheets, unzip, zip, sharedItems, forceRecalc } from './xlsxTransplant';

export const LOBBY_SECTIONS = [
  { key: '1000', file: '1000_감사계약(1000~1200)', label: '감사계약', stage: '계획' },
  { key: '2000', file: '2000_위험평가(2000~2700)', label: '위험평가', stage: '계획' },
  { key: '3000', file: '3000_위험대응(3000~3700)', label: '위험대응', stage: '중간·기말' },
  { key: '8000', file: '8000_감사종결(8100~8700)', label: '감사종결', stage: '기말' },
] as const;
export type LobbyKey = (typeof LOBBY_SECTIONS)[number]['key'];

function keyOfCode(name: string): LobbyKey | null {
  const m = /^\s*(\d)\d{3}/.exec(name);
  if (!m) return null;
  const d = Number(m[1]);
  if (d === 1) return '1000';
  if (d === 2) return '2000';
  if (d >= 3 && d <= 7) return '3000';
  return '8000';
}

/** 시트 이름 → 섹션. 순서가 뜻을 가지므로 워크북 순서대로 넘긴다. */
export function lobbySections(names: string[]): Map<string, LobbyKey> {
  const out = new Map<string, LobbyKey>();
  let cur: LobbyKey = '1000';
  for (const n of names) {
    const k = keyOfCode(n);
    if (k) cur = k;
    out.set(n, cur);
  }
  return out;
}

const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 수식 글(XML 그대로)에서 이 시트들을 가리키는지 — 「'조서표지(공통사항)'!B14」·「조서목록!D5」 */
export function refsAny(formulaXml: string, names: string[]): boolean {
  return names.some((nm) => {
    const x = nm.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const q = x.replace(/'/g, "''");
    return new RegExp(`(^|[^A-Za-z0-9_가-힣.])('${reEsc(q)}'|'${reEsc(q.replace(/'/g, '&apos;&apos;'))}'|&apos;${reEsc(q)}&apos;|${reEsc(x)})!`).test(formulaXml);
  });
}

/**
 * 시트 XML 에서 지운 시트를 가리키는 수식을 값으로 굳힌다 — 순수.
 * 공유 수식은 주인(ref 가 있는 것)이 가리키면 같은 si 의 자식까지 함께 굳힌다.
 * 수식 문자열 셀(t="str")은 인라인 문자열로 바꾼다(수식 없는 str 은 엑셀이 싫어한다).
 */
/** 굳힐 때 캐시 값이 없으면(JAYTAX 가 지은 판은 엑셀이 한 번도 계산하지 않았다) 단순한 꼴만 직접 푼다. */
export type CellLookup = (sheet: string, ref: string) => { text?: string; num?: string } | null;

const unq = (s: string) => s.replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
/** 「'조서표지(공통사항)'!B14」·「조서목록!D5」·「IF(조서목록!D5="","",조서목록!D5)」 → 시트·칸 */
export function simpleRef(formulaXml: string): { sheet: string; ref: string } | null {
  const f = unq(formulaXml).trim();
  const one = /^(?:'((?:[^']|'')+)'|([^'!()=,"]+))!\$?([A-Z]{1,3})\$?(\d+)$/;
  let m = one.exec(f);
  if (!m) {
    const w = /^IF\((.+?)="","",(.+?)\)$/.exec(f);
    if (w && w[1] === w[2]) m = one.exec(w[1]);
  }
  if (!m) return null;
  return { sheet: (m[1] ?? m[2]).replace(/''/g, "'"), ref: `${m[3]}${m[4]}` };
}

export function freezeRefs(xml: string, gone: string[], lookup?: CellLookup): { xml: string; frozen: number } {
  if (!gone.length) return { xml, frozen: 0 };
  const deadSi = new Set<string>();
  for (const m of xml.matchAll(/<f\b([^>]*)>([\s\S]*?)<\/f>/g)) {
    const si = /\bt="shared"/.test(m[1]) ? /\bsi="(\d+)"/.exec(m[1])?.[1] : undefined;
    if (si !== undefined && refsAny(m[2], gone)) deadSi.add(si);
  }
  let frozen = 0;
  const out = xml.replace(/<c\b([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g, (whole, attrs: string, _tail: string, inner: string | undefined) => {
    if (!inner || !/<f\b/.test(inner)) return whole;
    const f = /<f\b([^>]*)(?:\/>|>([\s\S]*?)<\/f>)/.exec(inner);
    if (!f) return whole;
    const si = /\bt="shared"/.test(f[1]) ? /\bsi="(\d+)"/.exec(f[1])?.[1] : undefined;
    const dead = (si !== undefined && deadSi.has(si)) || (f[2] !== undefined && refsAny(f[2], gone));
    if (!dead) return whole;
    frozen++;
    let v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
    let a = attrs;
    if (v === undefined && lookup && f[2] !== undefined) {
      const r = simpleRef(f[2]);
      const got = r ? lookup(r.sheet, r.ref) : null;
      if (got?.num !== undefined) { a = a.replace(/\s*\bt="[^"]*"/, ''); return `<c${a}><v>${got.num}</v></c>`; }
      if (got?.text !== undefined) {
        a = a.replace(/\s*\bt="[^"]*"/, '');
        return got.text === '' ? `<c${a}/>` : `<c${a} t="inlineStr"><is><t xml:space="preserve">${got.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</t></is></c>`;
      }
    }
    if (/\bt="str"/.test(a)) {
      a = a.replace(/\bt="str"/, 't="inlineStr"');
      return v === undefined || v === '' ? `<c${a.replace(/\s*\bt="inlineStr"/, '')}/>` : `<c${a}><is><t xml:space="preserve">${v}</t></is></c>`;
    }
    return v === undefined ? `<c${a.replace(/\s*\bt="[^"]*"/, '')}/>` : `<c${a}><v>${v}</v></c>`;
  });
  return { xml: out, frozen };
}

/** 지운 시트를 가리키는 입력 규칙·조건부 서식 덩어리를 뺀다. */
function dropDeadRules(xml: string, gone: string[]): string {
  let s = xml.replace(/<dataValidation\b[^>]*>[\s\S]*?<\/dataValidation>/g, (m) => (refsAny(m, gone) ? '' : m));
  s = s.replace(/<dataValidations\b[^>]*>(\s*)<\/dataValidations>/g, '');
  s = s.replace(/<dataValidations\b([^>]*)\bcount="\d+"([^>]*)>([\s\S]*?)<\/dataValidations>/g, (_m, a, b, body: string) =>
    `<dataValidations${a}count="${(body.match(/<dataValidation\b/g) ?? []).length}"${b}>${body}</dataValidations>`);
  s = s.replace(/<conditionalFormatting\b[^>]*>[\s\S]*?<\/conditionalFormatting>/g, (m) => (refsAny(m, gone) ? '' : m));
  return s;
}

/** 원본 워크북에서 칸 값 찾기 — 값·공유문자열·인라인 문자열, 단순 참조 수식이면 따라간다(3단까지). */
function makeLookup(files: Record<string, Uint8Array>, all: { name: string; part: string }[]): CellLookup {
  const ss = files['xl/sharedStrings.xml'] ? sharedItems(strFromU8(files['xl/sharedStrings.xml'])) : [];
  const plain = (si: string) => [...si.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unq(m[1])).join('');
  const cache = new Map<string, string>();
  const xmlOf = (sheet: string) => {
    if (!cache.has(sheet)) { const e = all.find((x) => x.name === sheet); cache.set(sheet, e && files[e.part] ? strFromU8(files[e.part]) : ''); }
    return cache.get(sheet)!;
  };
  const look = (sheet: string, ref: string, depth: number): { text?: string; num?: string } | null => {
    const m = new RegExp(`<c r="${ref}"(\\s[^>]*?)?(?:/>|>([\\s\\S]*?)</c>)`).exec(xmlOf(sheet));
    if (!m) return { text: '' };
    const attrs = m[1] ?? '';
    const inner = m[2] ?? '';
    const t = /\bt="([^"]*)"/.exec(attrs)?.[1];
    const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
    if (t === 's' && v !== undefined) return { text: plain(ss[Number(v)] ?? '') };
    if (t === 'inlineStr') return { text: plain(inner) };
    if (v !== undefined) return t === 'str' ? { text: unq(v) } : t === 'b' || t === 'e' ? null : { num: v };
    const f = /<f\b[^>]*>([\s\S]*?)<\/f>/.exec(inner)?.[1];
    if (f && depth > 0) { const r = simpleRef(f); if (r) return look(r.sheet, r.ref, depth - 1); }
    return f ? null : { text: '' };
  };
  return (sheet, ref) => look(sheet, ref, 3);
}

export interface LobbyPart { key: LobbyKey; fileName: string; sheets: string[]; frozen: number; bytes: Uint8Array }

/** 한 섹션 파일 — 그 섹션 시트가 없으면 null. */
export function lobbyPart(book: Uint8Array, key: LobbyKey): LobbyPart | null {
  const files = unzip(book);
  const all = sheetEntries(files);
  const sec = lobbySections(all.map((e) => e.name));
  const keep = all.filter((e) => sec.get(e.name) === key);
  if (!keep.length) return null;
  const gone = all.filter((e) => sec.get(e.name) !== key).map((e) => e.name);

  const lookup = makeLookup(files, all);
  let frozen = 0;
  for (const e of keep) {
    if (!files[e.part]) continue;
    const r = freezeRefs(strFromU8(files[e.part]), gone, lookup);
    frozen += r.frozen;
    files[e.part] = strToU8(dropDeadRules(r.xml, gone));
  }
  removeSheets(files, gone);
  forceRecalc(files); // 같은 시트 안의 「IF(H3="","",H3)」 같은 것도 열 때 다시 계산
  // 남은 시트가 다 숨김이면 엑셀이 못 연다 — 첫 시트를 보이게.
  let wb = strFromU8(files['xl/workbook.xml']);
  const tags = [...wb.matchAll(/<sheet\b[^>]*?\/>/g)].map((m) => m[0]);
  if (tags.length && tags.every((t) => /\bstate="(hidden|veryHidden)"/.test(t))) {
    wb = wb.replace(tags[0], tags[0].replace(/\s+state="[^"]*"/, ''));
  }
  // 열 때 탭 — 보이는 첫 시트로
  const vis = [...wb.matchAll(/<sheet\b[^>]*?\/>/g)].map((m) => !/\bstate="(hidden|veryHidden)"/.test(m[0]));
  const at = Math.max(0, vis.indexOf(true));
  wb = wb.replace(/<workbookView\b[^>]*?\/?>/, (v) => (/\bactiveTab="/.test(v) ? v.replace(/\bactiveTab="\d+"/, `activeTab="${at}"`) : v.replace(/<workbookView\b/, `<workbookView activeTab="${at}"`)));
  files['xl/workbook.xml'] = strToU8(wb);
  // 시트마다 「선택된 탭」 표시가 남아 있으면 여러 장이 묶여 열린다 — 하나만.
  const kept = sheetEntries(files);
  kept.forEach((e, k) => {
    if (!files[e.part]) return;
    const x = strFromU8(files[e.part]).replace(/(<sheetView\b[^>]*?)\s+tabSelected="1"/g, '$1');
    files[e.part] = strToU8(k === at ? x.replace(/<sheetView\b/, '<sheetView tabSelected="1"') : x);
  });
  return { key, fileName: `${LOBBY_SECTIONS.find((s) => s.key === key)!.file}.xlsx`, sheets: keep.map((e) => e.name), frozen, bytes: zip(files) };
}

/** 섹션별 시트 수 — 화면 안내용 */
export function lobbyPlan(sheetNames: string[]): { key: LobbyKey; sheets: string[] }[] {
  const sec = lobbySections(sheetNames);
  return LOBBY_SECTIONS.map((s) => ({ key: s.key, sheets: sheetNames.filter((n) => sec.get(n) === s.key) }));
}
