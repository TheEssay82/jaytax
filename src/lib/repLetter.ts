// 경영자확인서 묶음 — 계산(사용자 2026-12-06 「3번 경영자확인서 묶음」). 순수 모듈 — 화면과 따로 시험한다.
//
// 작년 실물(더그림·알티스트·대양, FY2025)을 맞대 보니 본문은 거의 같지만 회사마다 고유 문단이 있다
// (알티스트 해외 종속회사 · 대양 휴면 피투자회사 · 더그림 연차유급휴가 회계변경 …). 그래서 공통 양식을 채우지 않고
// **그 회사의 작년 확인서를 틀로 날짜만 한 해 옮긴다**:
//   · 제목 줄 날짜(확인서 일자) → 올해 감사보고서일(= 심리완료일), 모르면 「YYYY년    월    일」
//   · 「…의 감사계약서」 앞 날짜 → 적어 둔 감사계약서 날짜, 모르면 작년 그대로 두고 확인할 곳에 올린다
//   · 결산일(예: 12월 31일) 날짜는 연도만 +1 — 당기·전기 둘 다
//   · 결산일이 아닌 작년 날짜, 「새로이 적용한」 회계변경 문장은 고치지 않고 「확인할 곳」으로 알려 준다
// Word 는 「2025」 를 「202」「5」 처럼 여러 run 으로 쪼개 두므로 문단 글자를 이어 붙여 찾고, 바꾼 글자는 첫 run 에 넣는다(서식 보존).

const XML_ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (m) => XML_ENT[m]);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface Edit { start: number; end: number; text: string }

/**
 * run 글자들에 바꾸기를 적용한다 — 바꾼 글자는 시작 글자가 있던 run 에 넣고, 걸친 다른 run 에서는 그 글자를 뺀다.
 * edits 는 겹치지 않아야 한다.
 */
export function applyEdits(runs: string[], edits: Edit[]): string[] {
  const es = [...edits].sort((a, b) => a.start - b.start);
  const out: string[] = [];
  let pos = 0;
  for (const r of runs) {
    let s = '';
    for (let i = 0; i < r.length; i++) {
      const at = pos + i;
      const e = es.find((x) => at >= x.start && at < x.end);
      if (!e) s += r[i];
      else if (at === e.start) s += e.text;
    }
    pos += r.length;
    out.push(s);
  }
  return out;
}

const DATE_RE = /(\d{4})(\s*)년(\s*)(\d{1,2})(\s*)월(\s*)(\d{1,2})(\s*)일/g;

/** 「2027년  3월  5일」 — 작년 제목 줄 모양(두 칸 띄움). 날짜가 없으면 빈칸 */
export function letterDateText(d: string | null, year: number): string {
  if (!d) return `${year}년    월    일`;
  const [y, m, dd] = d.split('-').map(Number);
  return `${y}년  ${m}월  ${dd}일`;
}
export function contractDateText(d: string): string {
  const [y, m, dd] = d.split('-').map(Number);
  return `${y}년 ${m}월 ${dd}일`;
}

export interface RollOpts {
  /** 올해 감사 대상 연도(작년 확인서는 fy-1) */ fy: number;
  /** 결산 월·일 — 기본 12-31 */ closing?: { m: number; d: number };
  /** 확인서 일자 = 감사보고서일(심리완료일) */ letterDate: string | null;
  /** 감사계약서 날짜 */ contractDate: string | null;
}
export interface RollResult {
  xml: string;
  /** 바꾼 것 — 화면에 그대로 보여 준다 */ changes: { what: string; from: string; to: string }[];
  /** 사람이 열어 볼 곳 */ checks: string[];
}

/** 한 문단의 글자에서 바꿀 곳을 찾는다 — 순수(시험용으로 따로 꺼냄) */
export function paragraphEdits(text: string, o: RollOpts, seen: { title: boolean }): { edits: Edit[]; changes: RollResult['changes']; checks: string[] } {
  const closing = o.closing ?? { m: 12, d: 31 };
  const edits: Edit[] = [];
  const changes: RollResult['changes'] = [];
  const checks: string[] = [];
  const isTitle = !seen.title && /경영자\s*확인서/.test(text) && /제\s*목/.test(text);
  const contractAt = text.indexOf('감사계약서');
  const dates = [...text.matchAll(DATE_RE)];
  // 「의 감사계약서」 바로 앞 날짜 — 그 문단에서 감사계약서 앞의 마지막 날짜
  const contractM = contractAt >= 0 ? dates.filter((m) => (m.index ?? 0) < contractAt).pop() : undefined;
  // 작년에도 비워 둔 계약일(「2025년   월   일의 감사계약서」 — 대양) — 날짜 꼴이 아니라 따로 찾는다
  const blank = contractAt >= 0 ? /(\d{4})\s*년\s+월\s+일\s*의\s*$/.exec(text.slice(0, contractAt)) : null;
  if (blank && (!contractM || (contractM.index ?? 0) < blank.index)) {
    const start = blank.index; const end = start + blank[0].replace(/\s*의\s*$/, '').length;
    if (o.contractDate) {
      const to = contractDateText(o.contractDate);
      edits.push({ start, end, text: to });
      changes.push({ what: '감사계약서 날짜', from: text.slice(start, end).replace(/\s+/g, ' '), to });
    } else checks.push('감사계약서 날짜가 작년에도 비어 있습니다 — 올해 계약일을 적으면 들어갑니다.');
  }
  for (const m of dates) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    const y = Number(m[1]); const mo = Number(m[4]); const d = Number(m[7]);
    if (isTitle) {
      const to = letterDateText(o.letterDate, o.fy + 1);
      edits.push({ start, end, text: to });
      changes.push({ what: '확인서 일자', from: m[0], to: to.replace(/\s+/g, ' ') });
      seen.title = true;
      continue;
    }
    if (m === contractM) {
      if (o.contractDate) {
        const to = contractDateText(o.contractDate);
        edits.push({ start, end, text: to });
        changes.push({ what: '감사계약서 날짜', from: m[0], to });
      } else {
        checks.push(`감사계약서 날짜를 작년 그대로(${m[0].replace(/\s+/g, ' ')}) 두었습니다 — 올해 계약일을 적으면 바뀝니다.`);
      }
      continue;
    }
    if (mo === closing.m && d === closing.d && (y === o.fy - 1 || y === o.fy - 2)) {
      edits.push({ start, end, text: `${y + 1}${m[2]}년${m[3]}${m[4]}${m[5]}월${m[6]}${m[7]}${m[8]}일` });
      continue;
    }
    if (y <= o.fy - 1) checks.push(`결산일이 아닌 작년 날짜 「${m[0]}」가 있습니다: 「${text.slice(Math.max(0, start - 25), end + 15).trim()}」`);
  }
  if (/새로이\s*적용한/.test(text)) checks.push(`작년 회계변경 문장이 있습니다 — 올해도 맞는지: 「${text.slice(0, 50)}…」`);
  return { edits, changes, checks };
}

/** 작년 확인서 document.xml → 올해. 바꾼 게 없는 문단은 손대지 않는다(무손실). */
export function rollLetterXml(xml: string, o: RollOpts): RollResult {
  const changes: RollResult['changes'] = [];
  const checks: string[] = [];
  const seen = { title: false };
  let fsShifted = 0;
  const out = xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => {
    const tRe = /(<w:t(?: [^>]*)?>)([^<]*)(<\/w:t>)/g;
    const runs = [...p.matchAll(tRe)];
    if (!runs.length) return p;
    const texts = runs.map((r) => unesc(r[2]));
    const r = paragraphEdits(texts.join(''), o, seen);
    changes.push(...r.changes);
    checks.push(...r.checks);
    if (!r.edits.length) return p;
    fsShifted += r.edits.length - r.changes.length;
    const next = applyEdits(texts, r.edits);
    let i = 0;
    return p.replace(tRe, (_, open: string, body: string, close: string) => {
      const n = next[i]; const was = texts[i]; i++;
      if (n === was) return open + body + close;
      const o2 = /xml:space=/.test(open) ? open : open.replace('<w:t', '<w:t xml:space="preserve"');
      return o2 + esc(n) + close;
    });
  });
  if (fsShifted) changes.push({ what: '결산일(당기·전기)', from: `${o.fy - 1}·${o.fy - 2}년`, to: `${o.fy}·${o.fy - 1}년 (${fsShifted}곳)` });
  if (!seen.title) checks.push('제목 줄(「제목: 재무제표감사 경영자확인서 … 날짜」)을 찾지 못해 확인서 일자를 바꾸지 못했습니다.');
  return { xml: out, changes, checks };
}

// ── 금융기관명세서 ─────────────────────────────────────────
export interface BankRow { no: number; name: string; branch: string; address: string; note: string }

/** 조회서 메뉴의 조회처 → 작년 명세서 줄(NO · 거래금융기관명 · 거래지점명 · 주소 · 비고). 전자조회는 주소 칸에 「전자조회」 */
export function bankRows(items: { seq: number; institution: string; is_electronic: boolean; address: string | null; dept: string | null }[]): BankRow[] {
  return [...items].sort((a, b) => a.seq - b.seq).map((it, i) => ({
    no: i + 1,
    name: it.institution,
    branch: it.is_electronic ? '' : (it.dept ?? ''),
    address: it.is_electronic ? '전자조회' : (it.address ?? ''),
    note: '',
  }));
}

// ── 파일 이름 — 작년 실물 그대로 ─────────────────────────────
export type RepKind = 'letter' | 'bank' | 'rp' | 'adj' | 'fs';
export const REP_KINDS: { kind: RepKind; label: string; how: string }[] = [
  { kind: 'letter', label: '경영자확인서 본문', how: '작년 확인서를 틀로 만들기' },
  { kind: 'bank', label: '거래 금융기관 명세', how: '조회서 메뉴에서 만들기' },
  { kind: 'rp', label: '특수관계자 거래명세서', how: '올리기' },
  { kind: 'adj', label: '수정사항집계표', how: '올리기' },
  { kind: 'fs', label: '재무제표·주석(날인용)', how: '올리기' },
];
const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, '').replace(/^(주식회사|㈜|\(주\))\s*/, '').trim();
const yy = (fy: number) => String(fy % 100).padStart(2, '0');

/** 묶음 안 파일 이름 — 작년 「경영자확인서(국문)_일반기업회계기준_<회사>_FY25.docx」 · 「FS감사_경영자확인서 별첨파일_…」 */
export function repFileName(kind: RepKind, company: string, fy: number, std: string, ext: string): string {
  const co = safe(company);
  const tail = `_${co}_FY${yy(fy)}.${ext}`;
  switch (kind) {
    case 'letter': return `경영자확인서(국문)_${std}${tail}`;
    case 'bank': return `FS감사_경영자확인서 별첨파일_금융기관명세서${tail}`;
    case 'rp': return `FS감사_경영자확인서 별첨파일_특수관계자명세서${tail}`;
    case 'adj': return `FS감사_경영자확인서 별첨파일_수정사항집계표${tail}`;
    case 'fs': return `FS감사_경영자확인서 별첨파일_재무제표및주석${tail}`;
  }
}
export const extOf = (name: string) => (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? 'bin').toLowerCase();
