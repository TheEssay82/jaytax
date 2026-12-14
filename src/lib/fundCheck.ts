// ③ 검증 — PEF·유한회사(투자목적회사) 보고서 **문구·대사 점검**.
//
// 숫자 풋팅(noteVerify)이 못 보는 것을 본다. 2026-12-14 사용자 검토지침(이니어스블라인드·파라다이스·프라하
// FY2025 보고서에서 실제로 나온 오기)의 7장 「템플릿에 넣을 자동 체크」를 옮겼다.
//   1. 감사의견 단락과 경영진 책임 단락의 작성기준 이름이 같은가(블라인드 FY25: 의견=5003호, 책임=일반기업회계기준)
//   2. 기준가격 주석의 순자산 = 재무상태표 자본총계, 기준가격 = 순자산 ÷ 좌수(블라인드 FY25: 33,319,149,315 ↔ 33,919,149,315)
//   3. 주석 금액 = 재무상태표 — 이미 tieOut(재무제표↔주석 대사)이 본다. 여기서는 하지 않는다.
//   4. 자본변동표 열 이름 = 재무상태표 과목 이름(결손금 ↔ 이익잉여금)
//   5. 회사 명칭 오기 — 유한회사는 「(유)」, 「(우)」는 오기
//   6. 금지 문구 — 2021.10.21 사모펀드 개편 전 조문·명칭, 유한회사 주석의 「제271조의19」(회계 근거 아님)
//   7. 지분증권 표의 주식수·지분율 빈칸
// 펀드 보고서(isFundReport)에서만 돈다 — 일반 회사에는 아무 말도 하지 않는다.
import { plain } from './dsdParse';
import { isFundReport, type NoteBlocks, type TableCell } from './dsdBlocks';
import { asNumber } from './noteSheet';
import type { FsLine } from './fsParse';
import type { Finding } from './noteVerify';

/** 개편 전 조문·명칭(지침 1장 「삭제 대상 문구」) — 어느 펀드 보고서에도 있으면 안 된다 */
const BANNED: { re: RegExp; why: string }[] = [
  { re: /경영참여형/, why: '2021.10.21 개편 전 명칭입니다 — 「기관전용 사모집합투자기구」로 쓰십시오.' },
  { re: /기관투자형/, why: '없는 명칭입니다(오기) — 「기관전용 사모집합투자기구」로 쓰십시오.' },
  { re: /제\s*271\s*조\s*제\s*19\s*항/, why: '「시행령 제271조 제19항」은 개편 전 조문입니다.' },
  { re: /제\s*249\s*조의\s*12\s*제\s*1\s*항\s*제\s*1\s*호/, why: '「제249조의12 제1항 제1호」는 개편 전 조문입니다.' },
  { re: /자본시장법\s*제\s*271\s*조의\s*19/, why: '제271조의19 는 시행령 조문입니다(법률로 잘못 적음).' },
];

const BASIS_5003 = /제\s*5003\s*호/;
const BASIS_GAAP = /일반기업회계기준/;

function basisOf(s: string): '5003호' | '일반기업회계기준' | null {
  if (BASIS_5003.test(s)) return '5003호';
  if (BASIS_GAAP.test(s)) return '일반기업회계기준';
  return null;
}

/** 문단 글자들(표 안 칸 포함) — 문구를 찾을 때 쓴다 */
function paragraphs(xml: string): string[] {
  return [...xml.matchAll(/<(P|TD|TE|TH|TU)\b[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => plain(m[2])).filter(Boolean);
}

const snip = (s: string, at: number) => `…${s.slice(Math.max(0, at - 14), at + 26)}…`;
const bare = (s: string) => s.replace(/<[^>]*>/g, '').replace(/\s/g, '').replace(/^(\(\d+\)|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.?|[IVX]+\.|\d+\.)/, '');

/** 1. 작성기준 */
function checkBasis(paras: string[], out: Finding[]): void {
  const op = paras.find((p) => /^우리의 의견으로는/.test(p));
  const mg = paras.find((p) => /^경영진은 .*에 따라 이 재무제표를/.test(p));
  const a = op ? basisOf(op) : null;
  const b = mg ? basisOf(mg.slice(0, 60)) : null;
  if (a && b && a !== b) {
    out.push({
      sheet: '감사보고서', note: '감사보고서', kind: '문구', level: '틀림', where: '경영진 책임 단락',
      says: `감사의견은 「${a}」인데 경영진과 지배기구의 책임 단락은 「${b}」입니다 — 같은 작성기준으로 맞추십시오.`,
    });
  }
}

/** 5·6. 금지 문구·명칭 오기 */
function checkWords(paras: string[], llc: boolean, out: Finding[]): void {
  const seen = new Set<string>();
  const hit = (where: string, says: string, level: Finding['level'] = '틀림') => {
    const k = says + where;
    if (seen.has(k)) return;
    seen.add(k);
    out.push({ sheet: '문구', note: '보고서 문구', kind: '문구', level, where, says });
  };
  for (const p of paras) {
    for (const b of BANNED) {
      const m = b.re.exec(p);
      if (m) hit(snip(p, m.index), b.why);
    }
    // 유한회사(일반기업회계기준) 보고서는 시행령 제271조의19 를 회계 근거로 쓰지 않는다(지침 0장 8)
    if (llc) {
      const m = /시행령\s*제\s*271\s*조의\s*19/.exec(p);
      if (m) hit(snip(p, m.index), '유한회사(일반기업회계기준) 보고서에 시행령 제271조의19 를 회계 근거로 쓰지 않습니다 — 일반기업회계기준 제31장 등으로 적으십시오.');
    }
    for (const m of p.matchAll(/[가-힣A-Za-z]{2,}\(우\)/g)) {
      hit(snip(p, m.index!), `「${m[0]}」 — 유한회사는 「(유)」입니다. 오기인지 보십시오.`, '살펴볼 것');
    }
  }
}

/** 4. 자본변동표 열 이름 ↔ 재무상태표 과목 */
function checkEquityNames(xml: string, fs: FsLine[], out: Finding[]): void {
  const bs = fs.filter((l) => l.statement === '재무상태표').map((l) => bare(l.label));
  const bsWord = bs.includes('결손금') ? '결손금' : bs.includes('이익잉여금') ? '이익잉여금' : null;
  if (!bsWord) return;
  // 제목은 목차에도 있다 — 제목마다 뒤따르는 표 두세 장에서 머리 칸(원본·결손금·총계)을 찾는다
  for (const t of xml.matchAll(/자\s*본\s*변\s*동\s*표\s*</g)) {
  const tm = /<TABLE\b[\s\S]*?<\/TABLE>/g;
  tm.lastIndex = t.index!;
  let m: RegExpExecArray | null;
  for (let k = 0; k < 3 && (m = tm.exec(xml)); k += 1) {
    const heads = [...m[0].matchAll(/<(TH|TD|TE)\b[^>]*>([\s\S]*?)<\/\1>/g)].slice(0, 8).map((c) => bare(c[2]));
    if (!heads.some((h) => /^총계$/.test(h))) continue;
    const sce = heads.includes('결손금') ? '결손금' : heads.includes('이익잉여금') ? '이익잉여금' : null;
    if (sce && sce !== bsWord) {
      out.push({
        sheet: '자본변동표', note: '자본변동표', kind: '문구', level: '살펴볼 것', where: '머리 칸',
        says: `자본변동표 열 이름은 「${sce}」, 재무상태표 과목은 「${bsWord}」입니다 — 같은 이름으로 맞추십시오.`,
      });
    }
    return;
  }
  }
}

const unitScale = (u?: string) => (u && /백만원/.test(u) ? 1e6 : u && /천원/.test(u) ? 1000 : 1);
/** 이 줄의 첫 숫자(라벨 칸 뒤) — 당기 열 */
function firstNum(row: TableCell[]): number | null {
  for (const c of row.slice(1)) {
    const n = asNumber(c.text.replace(/좌|원|주/g, ''));
    if (n != null) return n;
  }
  return null;
}
function decimalsOf(row: TableCell[]): number {
  for (const c of row.slice(1)) {
    const m = /\.(\d+)/.exec(c.text);
    if (m) return m[1].length;
    if (asNumber(c.text) != null) return 0;
  }
  return 0;
}

/** 2. 기준가격 주석 ↔ 재무상태표 */
function checkNav(blocks: NoteBlocks[], fs: FsLine[], out: Finding[]): void {
  const equity = fs.find((l) => l.statement === '재무상태표' && bare(l.label) === '자본총계')?.cur;
  for (const nb of blocks) {
    if (!/기준가격/.test(nb.title)) continue;
    for (const b of nb.blocks) {
      if (b.kind !== 'table' || b.isUnitMark) continue;
      const k = unitScale(b.unit);
      const find = (re: RegExp) => b.rows.find((r) => re.test(bare(r[0]?.text ?? '')));
      const navRow = find(/^(순자산|자본총계|순자산총계)/);
      const unitsRow = find(/^(총?출자좌수|총좌수|좌수)/);
      const priceRow = find(/^(좌당)?기준가격/);
      const nav = navRow ? firstNum(navRow) : null;
      if (nav != null && equity != null && Math.abs(nav * k - equity) >= k) {
        out.push({
          sheet: `주석 ${nb.no}`, note: `${nb.no}. ${nb.title}`, kind: '대사', level: '틀림', where: '순자산',
          says: `주석의 순자산 ${(nav * k).toLocaleString('ko-KR')} 이 재무상태표 자본총계 ${equity.toLocaleString('ko-KR')} 와 다릅니다.`,
          diff: nav * k - equity,
        });
      }
      const units = unitsRow ? firstNum(unitsRow) : null;
      const price = priceRow ? firstNum(priceRow) : null;
      if (nav != null && units && price != null) {
        const d = decimalsOf(priceRow!);
        const want = Number((nav * k / (units * (/천좌/.test(b.unit ?? '') ? 1000 : 1))).toFixed(d));
        if (Math.abs(want - price) > 10 ** -d / 2 + 1e-9) {
          out.push({
            sheet: `주석 ${nb.no}`, note: `${nb.no}. ${nb.title}`, kind: '대사', level: '틀림', where: '기준가격',
            says: `순자산 ÷ 좌수 = ${want} 인데 기준가격은 ${price} 입니다.`,
          });
        }
      }
    }
  }
}

/** 7. 지분증권 표의 주식수·지분율 빈칸 */
function checkHoldings(blocks: NoteBlocks[], out: Finding[]): void {
  for (const nb of blocks) {
    for (const b of nb.blocks) {
      if (b.kind !== 'table' || b.isUnitMark) continue;
      const head = b.rows.slice(0, 3).flat();
      const cols = head.filter((c) => /주식수|지분율/.test(bare(c.text)) && c.colspan === 1);
      if (!cols.length) continue;
      const headRows = new Set(b.rows.slice(0, 3).filter((r) => r.some((c) => cols.includes(c))).map((r) => b.rows.indexOf(r)));
      b.rows.forEach((r, i) => {
        if (i <= Math.max(...headRows)) return;
        const label = bare(r[0]?.text ?? '');
        if (!label || /^합계|^소계|^계$|^\(\*|:$/.test(label)) return;
        if (!r.some((c) => c.col > 0 && asNumber(c.text) != null)) return;   // 금액 없는 소제목 줄
        for (const h of cols) {
          const c = r.find((x) => x.col === h.col);
          if (c && !c.text.trim()) {
            out.push({
              sheet: `주석 ${nb.no}`, note: `${nb.no}. ${nb.title}`, kind: '빈칸', level: '살펴볼 것',
              where: b.period === '전기' ? `${label}(전기)` : label, says: `「${bare(h.text)}」 칸이 비어 있습니다.`,
            });
          }
        }
      });
    }
  }
}

/**
 * 펀드 보고서 점검. `numbers` 가 거짓이면 문구만 본다 — 엑셀 갈래에서는 ① 의 DSD 가 작년 것(또는 틀)이라
 * 숫자를 대 볼 대상이 아니고, 올해 숫자는 엑셀 검증이 본다. 글은 ④ 에서 그대로 이어지므로 늘 본다.
 */
export function fundChecks(xml: string, fs: FsLine[], blocks: NoteBlocks[], numbers: boolean): Finding[] {
  if (!isFundReport(xml)) return [];
  const out: Finding[] = [];
  const paras = paragraphs(xml);
  const op = paras.find((p) => /^우리의 의견으로는/.test(p)) ?? '';
  const llc = basisOf(op) === '일반기업회계기준' || (!op && /유한회사/.test(paras.slice(0, 40).join(' ')));
  checkBasis(paras, out);
  checkWords(paras, llc, out);
  checkEquityNames(xml, fs, out);
  if (numbers) {
    checkNav(blocks, fs, out);
    checkHoldings(blocks, out);
  }
  return out;
}
