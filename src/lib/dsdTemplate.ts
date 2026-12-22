/**
 * PEF·유한회사 **표준 보고서 틀** — 작년 감사보고서(.dsd)에서 회사·상대방 이름과 금액을 지운 틀(2026-12-15).
 *
 * 초도감사 펀드·유한회사(투자목적회사)는 작년 보고서가 없다. 비슷한 회사 보고서를 「다른 회사 보고서를 틀로」(dsdBorrow)
 * 쓰면 되지만, 그 파일을 찾는 일과 남의 회사 숫자가 든 파일을 돌려 쓰는 일이 남는다. 그래서 이름·금액을
 * 지운 틀을 **서버에 한 벌** 둔다 — 「파일은 서버에 두지 않는다」 원칙의 두 번째 예외(사용자 2026-12-15:
 * 「비운 틀만 서버 보관」). 지우는 일은 **브라우저에서** 하고, 지운 결과만 올린다.
 *
 * 지우는 것:
 *   · 회사 이름(틀 회사) → PLACEHOLDER. ① 이 그 글자를 「바꿀 회사 이름」으로 쓰면 새 회사 이름이 들어간다.
 *   · 상대방 이름(사원·투자회사·특수관계자 — 사람이 고친 목록) → 「A사」「B사」…
 *   · 금액 — 칸 전체가 숫자인 것, 글 속의 쉼표 금액(「23,231,508,000원」)·소수 비율 → 자릿수 모양은 두고 0 으로.
 *     연도(2025)·기수·날짜·작은 정수(일수 365 등)는 둔다 — 연도·기수는 다른 회사 틀이 옮겨 준다.
 *
 * **글자만** 바꾼다 — 태그·속성·순서는 그대로(무손실 왕복 원칙).
 */
import { unzipSync, strFromU8, strToU8 } from 'fflate';
import { repackZip } from './dsdZip';

/** 틀의 회사 이름 자리 — 쓸 때 ① 「바꿀 회사 이름」에 이 글자를 넣는다 */
export const PLACEHOLDER = '○○○';

export type TemplateKind = 'PEF' | '유한회사';
/** 계속감사(전기 감사보고서가 있는 회사) · 초도감사(첫 감사) — 틀이 다르다(사용자 2026-12-15) */
export type AuditType = '계속' | '초도';

/** 감사받는 회사가 합자회사면 PEF, 아니면 유한회사(투자목적회사) — 유한회사 글에도 「사모집합투자기구」가 나온다 */
export function guessKind(auditee: string): TemplateKind {
  return /합자회사\s*$/.test((auditee ?? '').trim()) ? 'PEF' : '유한회사';
}

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (m) => ENT[m]);
const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** 글자 마디(태그 사이)마다 f 를 적용한다 — 태그·속성은 손대지 않는다 */
function mapText(xml: string, f: (t: string) => string): string {
  return xml.replace(/>([^<]+)</g, (m, raw: string) => {
    const t = decode(raw), u = f(t);
    return u === t ? m : `>${encode(u)}<`;
  });
}

/** 글만 — 후보를 찾을 때 */
function plainText(xml: string): string {
  return [...xml.matchAll(/>([^<]+)</g)].map((m) => decode(m[1])).join('\n');
}

const CORP = '(?:㈜|\\(주\\)|주식회사)';
const WORD = '[가-힣A-Za-z0-9&·]';
/** 이름 꼬리 — 금융기관·펀드·공제회 */
const TAIL = '(?:중앙회|공제회|캐피탈|증권|은행|투자신탁(?:제?\\d+호)?|파트너스|에쿼티|자산운용|조합|기금|재단|생명|화재|보험|인베스트먼트|홀딩스)';
/** 회계 용어인데 꼬리가 같은 것 */
const NOT_NAME = /(유가|지분|채무|매도가능|단기매매|만기보유|수익|관계기업|파생|전환|교환|신주인수권부?)증권$|^(투자|출자|사모|합자|조합|금융|보험|은행|증권)$/;

/**
 * 지울 상대방 이름 후보 — ㈜·(주)·주식회사가 붙은 이름, 금융기관·펀드 꼬리가 붙은 이름.
 * 사람이 화면에서 고친 뒤 sanitize 에 넘긴다. 회사 자신(names)은 뺀다.
 */
export function partyCandidates(xml: string, names: string[] = []): string[] {
  const text = plainText(xml);
  const found = new Map<string, number>();
  const add = (s: string) => {
    const t = s.trim();
    const rest = t.replace(/^(㈜|\(주\)|주식회사)\s*/, '');
    if (/^(에게|등|의|는|은|이|가|를|와|과|로|으로|에서|및|또는|소유|발행)/.test(rest) && rest !== t) return;
    if (!/[가-힣A-Za-z]{2}/.test(rest)) return;
    if (t.length < 3 || NOT_NAME.test(t.replace(/^(㈜|\(주\)|주식회사)|(㈜|\(주\)|주식회사)$/g, ''))) return;
    if (names.some((n) => n && (t.includes(n) || n.includes(t)))) return;
    found.set(t, (found.get(t) ?? 0) + 1);
  };
  for (const re of [
    new RegExp(`${CORP} ?${WORD}{2,30}`, 'g'),
    new RegExp(`${WORD}{2,30}${CORP}`, 'g'),
    new RegExp(`${WORD}{1,30}${TAIL}(?!${WORD})`, 'g'),
  ]) for (const m of text.matchAll(re)) add(m[0]);
  // 짧은 것이 긴 것 안에 들면 긴 것만(「메리츠증권」 ⊂ 「메리츠증권㈜」)
  const all = [...found.keys()];
  return all.filter((a) => !all.some((b) => b !== a && b.includes(a))).sort((a, b) => text.indexOf(a) - text.indexOf(b));
}

/** 칸 전체가 금액·비율인가 — 「1,234」「(1,234)」「-1,234」「93.81」「0.2779」「12.0%」 */
const WHOLE_NUM = /^\s*\(?-?\d[\d,]*(?:\.\d+)?\)?\s*%?\s*$/;
const zero = (s: string) => s.replace(/[1-9]/g, '0');

/** 금액을 0 으로 — 연도·작은 정수는 둔다 */
export function zeroAmounts(t: string): string {
  if (WHOLE_NUM.test(t)) {
    const d = t.replace(/[^\d.]/g, '');
    if (/^(?:19|20)\d{2}$/.test(d)) return t;                 // 연도 한 칸
    if (!/[,.]/.test(t) && d.length < 4) return t;           // 일수·개수
    return zero(t);
  }
  return t
    .replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g, zero)          // 글 속 쉼표 금액
    .replace(/\d+\.\d+(?=\s*(?:%|원))/g, zero);              // 글 속 소수 비율·기준가격(「당기 1.94원」)
}

export interface SanitizeOpts {
  /** 틀 회사 이름(여럿) — PLACEHOLDER 로 */ names: string[];
  /** 상대방 이름 — 「A사」「B사」… 로 */ parties: string[];
}

export interface SanitizeResult {
  xml: string;
  /** 이름을 바꾼 마디 */ named: number;
  /** 금액을 0 으로 바꾼 마디 */ zeroed: number;
  /** 상대방 → 바꾼 이름 */ partyMap: [string, string][];
}

const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : `Z${i - 25}`);

export function sanitizeXml(xml: string, o: SanitizeOpts): SanitizeResult {
  // **문서 머리(DOCUMENT-HEADER)는 숫자를 건드리지 않는다** — 서식 버전 「6.0」·감사인 고유번호를 0 으로 바꿨더니
  // 편집기가 읽기 전용으로 열었다(NH이니어스현대 사전작성본, 사용자 2026-12-15). 머리에서는 회사 이름만 지우고
  // 틀 회사의 법인등록번호는 비운다.
  const cut = xml.indexOf('</DOCUMENT-HEADER>');
  if (cut > 0) {
    const names = [...new Set(o.names.map((x) => x.trim()).filter((x) => x.length >= 2))].sort((a, b) => b.length - a.length);
    const head = mapText(xml.slice(0, cut), (t) => { let u = t; for (const n of names) u = u.split(n).join(PLACEHOLDER); return u; })
      .replace(/(<EXTRACTION ACODE="CRP_RGS_NO"[^>]*>)[^<]*(<\/EXTRACTION>)/, '$1$2');
    const body = sanitizeBody(xml.slice(cut), o);
    return { ...body, xml: head + body.xml };
  }
  return sanitizeBody(xml, o);
}

function sanitizeBody(xml: string, o: SanitizeOpts): SanitizeResult {
  const names = [...new Set(o.names.map((s) => s.trim()).filter((s) => s.length >= 2))].sort((a, b) => b.length - a.length);
  const parties = [...new Set(o.parties.map((s) => s.trim()).filter((s) => s.length >= 2))];
  const partyMap: [string, string][] = parties.map((p, i) => [p, `${letter(i)}사`]);
  const byLen = [...partyMap].sort((a, b) => b[0].length - a[0].length);
  let named = 0, zeroed = 0;
  // 본점 소재지 표 — 「(도로명주소)」「(전   화)」 다음 칸이 회사 주소·전화
  let prev = '';
  const out = mapText(xml, (t) => {
    if (!t.trim()) return t;
    const after = prev; prev = t.trim();
    if (/^\((?:도로명주소|지번주소|전\s*화)\)$/.test(after.replace(/\s+/g, ' '))) { named++; return '○○'; }
    let u = t;
    for (const n of names) u = u.split(n).join(PLACEHOLDER);
    for (const [p, to] of byLen) u = u.split(p).join(to);
    if (u !== t) named++;
    const z = zeroAmounts(u);
    if (z !== u) zeroed++;
    return z;
  });
  return { xml: out, named, zeroed, partyMap };
}

/** meta.xml 의 회사 이름(regname) — 복사해 만든 파일이면 엉뚱한 회사가 남아 있다 */
function sanitizeMeta(meta: string): string {
  // 비워 둔다 — 새로 만든 문서와 같은 모양(「00000000」·「○○○」 은 편집기에 엉뚱한 회사로 보인다)
  return meta.replace(/(regname=")[^"]*(")/i, '$1$2').replace(/(regcik=")[^"]*(")/i, '$1$2');
}

/** 편집기가 쓰는 ZIP 항목 속성 — 편집기로 저장한 원본이 모두 이 값이다. */
const DSD_ATTRS = 0x81B40020;
/** 우리 법인의 DART 감사인 고유번호 — 우리가 낸 감사보고서 머리 「AUDIT_CIK」 에 모두 이 값 */
export const FIRM_AUDIT_CIK = '00260277';

/**
 * 지운 결과를 편집기가 여는 모양으로 묶는다 — 항목 속성은 원본 편집기 값으로.
 * 바꾼 항목(본문·meta)만 새로 적고 그림 등은 **이름 바이트까지** 원본 그대로(dsdZip.repackZip, 0x0078 사고 2026-12-22).
 */
function packDsd(src: Uint8Array, replace: Record<string, Uint8Array>): Uint8Array {
  return repackZip(src, replace, { attrs: DSD_ATTRS });
}

/**
 * **이미 올린 틀 고치기** — v3.134~3.136.1 에 만든 틀은 문서 머리 숫자까지 0 으로 바뀌어(서식 버전 「0.0」·감사인 「00000000」)
 * 편집기가 읽기 전용으로 연다. 「표준 틀에서 고르기」로 내려받을 때 되살린다 — 서버의 틀은 다시 올리지 않아도 된다.
 * 고칠 것이 없으면 들어온 바이트를 그대로 돌려준다.
 */
export function repairTemplate(src: Uint8Array): Uint8Array {
  const files = unzipSync(src);
  const body = files['contents.xml'];
  if (!body) return src;
  const xml = strFromU8(body);
  const fixed = xml
    // 서식 버전 — 감사보고서(00760)의 2022-10-27 서식은 6.0
    .replace(/(<FORMULA-VERSION ADATE="20221027">)0\.0(<\/FORMULA-VERSION>)/, (m, a: string, b: string) => (/<DOCUMENT-NAME ACODE="00760"/.test(xml) ? `${a}6.0${b}` : m))
    .replace(/(<EXTRACTION ACODE="AUDIT_CIK"[^>]*>)0{8}(<\/EXTRACTION>)/, `$1${FIRM_AUDIT_CIK}$2`)
    .replace(/(<EXTRACTION ACODE="CRP_RGS_NO"[^>]*>)0+(<\/EXTRACTION>)/, '$1$2');
  const meta = files['meta.xml'] ? strFromU8(files['meta.xml']) : '';
  const metaFixed = meta.replace(/regcik="0{8}"/i, 'regcik=""').replace(new RegExp(`regname="${PLACEHOLDER}"`), 'regname=""');
  if (fixed === xml && metaFixed === meta) return src;
  const replace: Record<string, Uint8Array> = { 'contents.xml': strToU8(fixed) };
  if (files['meta.xml']) replace['meta.xml'] = strToU8(metaFixed);
  return packDsd(src, replace);
}

/** .dsd 바이트 → 지운 .dsd 바이트 */
export function sanitizeDsd(src: Uint8Array, o: SanitizeOpts): { bytes: Uint8Array } & Omit<SanitizeResult, 'xml'> {
  const body = unzipSync(src)['contents.xml'];
  if (!body) throw new Error('DSD 안에 본문(contents.xml)이 없습니다.');
  const r = sanitizeXml(strFromU8(body), o);
  const meta = unzipSync(src, { filter: (f) => f.name === 'meta.xml' })['meta.xml'];
  const replace: Record<string, Uint8Array> = { 'contents.xml': strToU8(r.xml) };
  if (meta) replace['meta.xml'] = strToU8(sanitizeMeta(strFromU8(meta)));
  return { bytes: packDsd(src, replace), named: r.named, zeroed: r.zeroed, partyMap: r.partyMap };
}
