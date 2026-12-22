// DSD 본문(contents.xml)에서 **주석 목록을 읽어내는 규칙**. 압축 해제는 dsdFile.ts 가 한다.
//
// DSD 는 확장자만 다를 뿐 ZIP 이고, 안에 contents.xml 한 장이 들어 있다. 본문은 DART4 XML 인데
// 문단은 <P>, 표는 <TABLE><TR><TD> 로 HTML 과 거의 같은 모양이다. **회사가 달라져도 문법이
// 같다** — ㈜넵튠(K-IFRS·상장)용으로 만든 이 규칙을 명진산업개발(일반기업회계기준·비상장)에
// 한 줄도 고치지 않고 돌려 주석 18개를 전부 잡았다(2026-09-12).
//
// 여기서는 ①에 필요한 것만 읽는다 — **주석 번호와 제목.** 표와 값을 읽는 일은 ②·③의 몫이다.

/** 태그를 걷어내고 공백을 정리한다. */
export function plain(s: string): string {
  const t = (s ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;cr;/g, ' ')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
  return t.replace(/\s+/g, ' ').trim();
}

/**
 * 주석 절만 잘라낸다 — 「주석」이라는 제목 다음부터 그 다음 제목 앞까지.
 *
 * 감사보고서 한 부에는 목차·감사의견·재무제표·주석·외부감사 실시내용이 함께 들어 있다.
 * 주석 밖의 표까지 읽으면 재무제표 본문이 주석으로 섞인다.
 */
export function notesSection(xml: string): string {
  const head = /<TITLE\b[^>]*>\s*주\s*석\s*<\/TITLE>/.exec(xml ?? '');
  if (!head) return '';
  const rest = (xml ?? '').slice(head.index + head[0].length);
  const next = /<TITLE\b[^>]*>/.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

/** 표 **밖**의 문단만. 표 안의 글은 주석 제목이 아니다. */
export function outerParagraphs(section: string): string[] {
  const s = section ?? '';
  const tables: [number, number][] = [];
  for (const m of s.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
    tables.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  }
  const inTable = (i: number) => tables.some(([a, b]) => a <= i && i < b);
  const out: string[] = [];
  for (const m of s.matchAll(/<P\b[^>]*>([\s\S]*?)<\/P>/g)) {
    if (inTable(m.index ?? 0)) continue;
    const t = plain(m[1]);
    if (t) out.push(t);
  }
  return out;
}

export function unescapeXml(s: string): string {
  return (s ?? '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&amp;cr;/g, '\n')
    .replace(/&amp;/g, '&');
}

export function escapeXml(s: string): string {
  // **큰따옴표는 건드리지 않는다.** 이 함수는 글자 내용에만 쓰고 속성값에는 쓰지 않는다 —
  // 글 안의 `"` 는 그대로 두어도 맞는 XML 이다. `&quot;` 로 바꾸면 손대지 않은 문단까지
  // 달라져 **무손실 왕복이 깨진다**: 린치핀 1. 일반사항의 「(이하 "회사")」가 그랬다
  // (2026-09-13). 읽을 때는 `&quot;` 도 그대로 푼다(unescapeXml).
  return (s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\n/g, '&amp;cr;');
}

/**
 * 한 문단 덩이를 **눈에 보이는 문단**으로 가른다. 빈 줄이 경계다.
 * 홑 줄바꿈은 같은 문단 안의 줄바꿈이라 가르지 않는다.
 */
export function splitParts(text: string): string[] {
  return (text ?? '').split(/\n[ \t]*\n+/).map((t) => t.trim()).filter(Boolean);
}

/** 가른 문단을 도로 잇는다 — DSD 한 칸에 담을 때. */
export function joinParts(parts: string[]): string {
  return parts.filter((p) => p != null).map((p) => String(p).trim()).filter(Boolean).join('\n\n');
}

/**
 * 머리글인지 볼 때 쓰는 글 — **첫 문단만** 본다.
 *
 * DSD 는 제목과 본문을 한 칸에 담되 사이에 빈 줄을 둔다. 공백을 먼저 다 뭉개면 그 경계를
 * 잃어서, 알티스트 1번이 「회사의 개요 주식회사 알티스트(이하 "당사")는 …」로 잘렸다.
 * 경계가 있으면 그것을 쓰고, 없을 때만 말머리로 자른다(cutTitle).
 */
/**
 * 머리글 판정용 글 — plain 과 같되, **제목 줄과 본문 줄을 가르는 홑 줄바꿈**을 표시(U+2029)로 남긴다.
 *
 * PEF·SPC 보고서는 「1. 일반사항&cr;오큘러스제1호사모투자 합자회사(이하 "당사")는 …」처럼 제목 뒤에
 * 빈 줄 없이 홑 줄바꿈만 두고 본문을 붙인다. plain 은 줄바꿈을 공백으로 뭉개서 제목이
 * 「일반사항 오큘러스제1호사모투자 합자회사(이하 "당사")는 자본시장과」로 잘렸다(2026-12-15, 7곳 전부).
 * 두 줄로 감긴 긴 제목과 헷갈리지 않게, **줄바꿈 뒤가 40자를 넘는 문장일 때만** 표시한다.
 * U+2029 는 정규식 `\s` 에 들어가므로 afterTitle 같은 공백 건너뛰기에는 영향이 없다.
 */
export const HEAD_BREAK = '\u2029';
export function plainHead(s: string): string {
  const t = (s ?? '').replace(/<[^>]+>/g, ' ');
  const i = t.indexOf('\n');
  if (i < 0) return plain(s);
  const head = plain(t.slice(0, i));
  const tail = plain(t.slice(i + 1));
  if (!/^\d{1,2}\s*\.\s*\S/.test(head) || tail.length <= 40) return plain(s);
  return `${head} ${HEAD_BREAK} ${tail}`;
}

export function headingCandidate(rawInner: string): string {
  return plain(splitParts(unescapeXml(rawInner))[0] ?? '');
}

export interface ParsedNote { no: number; title: string }

/**
 * 「1. 회사의 개요」처럼 번호로 시작하는 문단을 주석의 머리로 본다.
 *
 * 두 가지를 조심한다.
 *  · **제목과 본문이 한 문단에 붙어 있는 경우가 있다** — 명진 파일의 「3. 유의적인 회계정책
 *    당사가 일반기업회계기준에 따라…」가 그랬다. 길이로 자르면 이런 것이 통째로 빠진다.
 *  · 본문 속의 「(1) 현금및현금성자산」이나 「2.2 측정기준」 같은 것을 주석으로 오인하면 안 된다.
 *
 * 그래서 **번호가 차례로 올라갈 때만** 주석의 시작으로 본다(앞 번호보다 크고 네 칸 안).
 * 이 규칙으로 명진 FY25 에서 1번부터 18번까지 전부 잡혔다.
 */
export function noteHeadings(paras: string[]): ParsedNote[] {
  const HEAD = /^\s*(\d{1,2})\s*\.\s*(\S[\s\S]*)$/;
  const out: ParsedNote[] = [];
  let last = 0;
  for (const p of paras) {
    const m = HEAD.exec(p);
    if (!m) continue;
    const no = Number(m[1]);
    // 첫 머리는 그대로 받는다(보통 1번이지만, 1번을 놓쳤어도 거기서부터 이어 세면 된다).
    // 그 뒤로는 **차례로 올라갈 때만** — 본문 속 「2.2 측정기준」·「(1) 현금및현금성자산」을
    // 주석으로 오인하지 않으려는 것이다.
    if (last === 0 ? no < 1 : (no <= last || no > last + 4)) continue;
    const title = cutTitle(m[2]);
    if (!title) continue;
    last = no;
    out.push({ no, title });
  }
  return out;
}

/**
 * 제목과 본문이 한 문단에 붙어 있을 때 **제목만 뗀다.**
 *
 * 실물에서 이런 것들이 나왔다(2026-09-12):
 *   「사용이 제한된 예금 등 보고기간종료일 현재 …」 · 「재고자산 (1) 보고기간종료일 …」
 *   「유형자산 기중 유형자산의 변동내역은 …」 · 「특수관계자 거래 2025년 7월 9일자로 …」
 * 본문이 시작되는 자리에는 대개 같은 말머리가 온다 — 그 앞에서 끊는다.
 * 어디서도 못 끊으면 40자에서 자른다. **제목은 화면에서 고칠 수 있으니 완벽할 필요는 없다.**
 */
export function cutTitle(rest: string): string {
  const s = (rest ?? '').trim();
  const marks = [
    new RegExp(`\\s*${HEAD_BREAK}`),               // 제목 줄 뒤 홑 줄바꿈(plainHead 표시)
    /\s{2,}/,                                   // 공백 두 칸 이상
    /\s*[(（](?:\d+|\*|주)/,                     // (1) · (*) · (주)
    /\s*[①-⑳]/,
    /\s\d+\.\d/,                                // 4.1 같은 하위 절
    /\s(?:당사|회사|보고기간|당기|전기|상기|기중|기말|기초|다음[과은의]|아래[와는]|\d{4}년)/,
  ];
  let cut = s.length;
  for (const re of marks) {
    const m = re.exec(s);
    if (m && (m.index ?? 0) > 0) cut = Math.min(cut, m.index);
  }
  let t = s.slice(0, cut).trim();
  if (t.length > 40) t = t.slice(0, 40).replace(/\s+\S*$/, '').trim();
  return t.replace(/[.,\s]+$/, '').trim();
}

/** DSD 본문에서 주석 목록을 읽는다. 못 읽으면 빈 배열 — 지어내지 않는다. */
/**
 * 글자를 꾸미는 인라인 태그 — 잎사귀 안에 들어 있어도 글자로 본다.
 *
 * 넵튠은 문단 일부를 `<SPAN USERMARK="0X000000">` 으로 감싼다. 우리가 만든 서식도 민 기수를
 * 붉게 칠하느라 `<SPAN>` 을 넣는다. 태그를 벗기지 않으면 제목을 못 알아본다.
 */
export const INLINE = 'SPAN|B|I|U|EM|STRONG|FONT|SUB|SUP|BR';

/** 글자를 꾸미는 태그를 벗긴다 — 글자만 남긴다. */
export function stripInline(raw: string): string {
  return (raw ?? '').replace(new RegExp(`</?(?:${INLINE})\\b[^>]*>`, 'g'), '');
}

/** 이 자리에 꾸미는 태그가 섞여 있는가 — 되돌릴 때 조심해야 한다. */
export function hasInline(raw: string): boolean {
  return new RegExp(`<(?:${INLINE})\\b`, 'i').test(raw ?? '');
}

/**
 * 주석 목록 — **문단마다** 제목인지 본다.
 *
 * 첫 문단만 보면 앞 주석의 서술 뒤에 이어 붙은 제목을 놓친다. 알티스트 20. 부가가치가
 * 그래서 ① 의 주석 목록에서 빠졌다(2026-09-13). 블록을 읽는 쪽(dsdBlocks)과 같은 규칙이어야
 * ① 과 ② 가 같은 개수를 본다.
 */
export function parseNoteList(xml: string): ParsedNote[] {
  const paras = outerParagraphRaw(notesSection(xml))
    .flatMap((raw) => splitParts(unescapeXml(stripInline(raw))).map(plainHead));
  return noteHeadings(paras);
}

/** 표 밖 <P> 의 **원문**(엔티티를 풀지 않은 그대로). 문단 경계를 살려야 할 때 쓴다. */
export function outerParagraphRaw(section: string): string[] {
  const s = section ?? '';
  const tables: [number, number][] = [];
  for (const m of s.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
    tables.push([m.index ?? 0, (m.index ?? 0) + m[0].length]);
  }
  const inTable = (i: number) => tables.some(([a, b]) => a <= i && i < b);
  const out: string[] = [];
  for (const m of s.matchAll(/<P\b[^>]*>([\s\S]*?)<\/P>/g)) {
    if (inTable(m.index ?? 0)) continue;
    if (m[1].trim()) out.push(m[1]);
  }
  return out;
}

/** 이 파일이 무슨 문서인지 — 감사보고서 / 감사전 재무제표 등. */
export function documentName(xml: string): string {
  return plain(/<DOCUMENT-NAME\b[^>]*>([\s\S]*?)<\/DOCUMENT-NAME>/.exec(xml ?? '')?.[1] ?? '');
}

/**
 * 내려받을 파일 이름의 머리 — 문서 종류대로(「감사보고서」·「감사전재무제표」). 못 읽으면 「감사보고서」.
 * ④ 가 감사전 재무제표(00860)도 「감사보고서_…」 로 내려주던 것(2026-12-22).
 */
export function docFilePrefix(xml: string): string {
  if (/<DOCUMENT-NAME\b[^>]*ACODE="00860"/.test(xml ?? '')) return '감사전재무제표';
  const n = documentName(xml).replace(/\s+/g, '').replace(/[\\/:*?"<>|]/g, '');
  return n || '감사보고서';
}

/** 본문에 박혀 있는 회계기간 — AUNITVALUE 로 구조화돼 있어 그대로 읽힌다. */
export function documentPeriod(xml: string): { from: string; to: string } | null {
  const pick = (unit: string) =>
    new RegExp(`AUNIT="${unit}"\\s+AUNITVALUE="(\\d{8})"`).exec(xml ?? '')?.[1] ?? '';
  const f = pick('PERIODFROM2') || pick('PERIODFROM');
  const t = pick('PERIODTO2') || pick('PERIODTO');
  const fmt = (s: string) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return f && t ? { from: fmt(f), to: fmt(t) } : null;
}

/**
 * 문서에 적힌 회사 이름 — `<COMPANY-NAME>`.
 *
 * 고른 작업 건과 다른 회사의 DSD 를 넣는 사고를 막으려고 읽는다. 표기가 조금씩 달라
 * (「명진산업개발(주)」 · 「(주)알티스트」) 딱 맞추지 말고 **느슨하게** 견주어야 한다.
 */
export function companyName(xml: string): string {
  return unescapeXml(/<COMPANY-NAME[^>]*>([^<]*)<\/COMPANY-NAME>/.exec(xml ?? '')?.[1] ?? '').trim();
}

/**
 * 감사받는 회사 이름 — 감사의견 첫 문장 「우리는 X(이하 "회사")의 재무제표를 감사하였습니다」에서.
 *
 * `<COMPANY-NAME>` 은 DART 편집기에서 다른 회사 파일을 복사해 만들면 **그 회사 이름이 그대로 남는다.**
 * PEF·SPC 7곳이 전부 「알파인기술투자주식회사」, 에스티이차전지는 「에이치앤아비즈」로 남아 있었다
 * (2026-12-15). 본문 문장이 진짜라 그것을 먼저 쓴다. 못 찾으면 빈 문자열.
 */
export function auditeeName(xml: string): string {
  const t = plain(unescapeXml(xml ?? '').replace(/<[^>]+>/g, ' '));
  const m = /우리는\s+(.{2,60}?)\s*[(（]\s*이하/.exec(t);
  return m ? m[1].trim() : '';
}

/** 회사 이름을 견줄 수 있게 다듬는다 — 괄호·법인격·공백을 뗀다. */
export function bareName(s: string): string {
  return (s ?? '')
    .replace(/\(\s*주\s*\)|주식회사|㈜|\(유\)|유한책임회사|유한회사|합자회사/g, '')
    .replace(/[\s()·.,\-]/g, '');
}
