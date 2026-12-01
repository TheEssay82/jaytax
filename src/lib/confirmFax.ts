// 조회서 FAX 조회 — 준비 단계 · FAX 표지(docx) (사용자 2026-12-01, 현대캐피탈).
//
// 현대캐피탈 같은 곳은 전자조회·우편을 받지 않고 FAX 만 받는다. 보내기까지:
//   ① 그 기관의 서면 조회서 양식 수령 → ② 스캔 → ③ 첨부 5종 준비 → ④ 하나팩스(발송 기록 관리)로 송부.
// ④ 는 기존 「발송」 처리가 맡고, ①~③ 을 체크리스트(confirmation_items.fax_checks, 0216)로 남긴다.
// FAX 표지는 사용자 양식(D:\Dropbox\9.행정폴더\발송업무_Control\현대캐피탈 팩스\현대캐피탈_팩스양식_샘플.docx)에서
// 값 자리만 {{…}} 로 비운 public/templates/confirm-fax-cover.docx 를 채운다.

/** 준비 단계 — 순서대로. 첨부 5종은 사용자 「현대캐피탈 참고사항」 그대로. */
export const FAX_STEPS = [
  { key: 'form', label: '양식 수령', hint: '그 기관의 서면 조회서 양식을 받았다' },
  { key: 'scan', label: '스캔', hint: '받은 양식을 스캔했다(조회서철 첨부)' },
  { key: 'cover', label: 'FAX 표지', hint: '회신주소지·담당자명·연락처 기재' },
  { key: 'confCover', label: '조회서 표지', hint: '' },
  { key: 'consent', label: '금융정보제공요구서', hint: '' },
  { key: 'bizReg', label: '사업자등록증', hint: '' },
  { key: 'seal', label: '인감증명서', hint: '' },
] as const;
export type FaxStepKey = (typeof FAX_STEPS)[number]['key'];

export function faxReady(checks: Record<string, string>): { done: number; total: number; ready: boolean } {
  const done = FAX_STEPS.filter((s) => checks[s.key]).length;
  return { done, total: FAX_STEPS.length, ready: done === FAX_STEPS.length };
}

/** FAX 표지에 들어가는 값 — 화면에서 고칠 수 있게 따로 둔다 */
export interface FaxCoverFields {
  받는곳: string;
  받는팩스: string;
  받는전화: string;
  보내는사람: string;
  보내는팩스: string;
  보내는전화: string;
  회사명: string;
  연도: string;
  날짜: string;
  회신주소: string;
  담당자: string;
  담당연락처: string;
  첨부서류: string;
}

export const FIRM_REPLY_ADDRESS = '서울시 영등포구 국회대로70길19 대하빌딩 6층 609호 인덕회계법인';
export const FIRM_FAX = '0303-3130-9965';
export const FAX_ATTACHMENTS = '금융기관조회서(표지)/금융거래 정보제공 요구서/사업자등록증/법인인감증명서/금융기관조회서 일반서류(Blank양식)';

/** 비고의 「FAX 02-…」에서 팩스번호(업로드·Control sheet 와 같은 자리) */
export const faxNumberOf = (note: string | null | undefined): string => /FAX\s*([\d-]{7,})/i.exec(note ?? '')?.[1] ?? '';

/** 기본값 — 회사·조회처·담당회계사에서. 보내는 사람·연락처는 화면이 사람마다 기억해 둔 값을 덮어쓴다. */
export function defaultFaxCover(
  conf: { companyName: string; fiscalYear: number; accountantName: string },
  item: { institution: string; phone: string; note: string },
  today: string,
): FaxCoverFields {
  return {
    받는곳: item.institution,
    받는팩스: faxNumberOf(item.note),
    받는전화: item.phone || '-',
    보내는사람: '',
    보내는팩스: FIRM_FAX,
    보내는전화: '',
    회사명: conf.companyName,
    연도: String(conf.fiscalYear),
    날짜: today,
    회신주소: FIRM_REPLY_ADDRESS,
    담당자: conf.accountantName,
    담당연락처: '',
    첨부서류: FAX_ATTACHMENTS,
  };
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** document.xml 의 {{이름}} 을 채운다 — 순수. 남은 자리표시가 있으면 빈칸으로. */
export function fillFaxXml(xml: string, f: FaxCoverFields): string {
  return xml.replace(/\{\{([^}]+)\}\}/g, (_, k: string) => esc(String((f as unknown as Record<string, string>)[k] ?? '')));
}

/** FAX 표지 docx 내려받기 */
export async function downloadFaxCover(f: FaxCoverFields): Promise<void> {
  const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate');
  const res = await fetch('/templates/confirm-fax-cover.docx');
  if (!res.ok) throw new Error('FAX 표지 양식을 불러오지 못했습니다.');
  const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
  files['word/document.xml'] = strToU8(fillFaxXml(strFromU8(files['word/document.xml']), f));
  const blob = new Blob([zipSync(files)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `FAX표지_${f.받는곳}_${f.회사명}_${f.연도}.docx`.replace(/[\\/:*?"<>|]/g, '');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
