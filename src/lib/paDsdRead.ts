// 결산지원 방 ② 진행 현황 — DSD 에서 주석별 채움 정도를 읽는다(설계 §4).
//
// 기존 엔진을 그대로 쓴다: dsdBlocks.parseNoteBlocks → noteSheet.layoutNote(keep) → noteVerify.verifyAll.
// 「감사전 재무제표」(DOCUMENT-NAME ACODE="00860", 사전제출용)도 같은 문법이라 그대로 읽힌다(2026-12-21 넵튠 1Q 실측).
//
// 채움 = 값이 하나라도 든 줄의 숫자 칸 가운데 값(숫자 또는 「-」)이 든 칸의 비율. 공시한 DSD 는 100% 이고, ② 로 작년 것을
// 이월한 초안은 당기 칸이 비어 있어 진행만큼 오른다. 숫자 칸이 없는 서술 주석은 null(「서술」).
import { documentName, documentPeriod } from './dsdParse';
import { parseNoteBlocks } from './dsdBlocks';
import { layoutNote, sheetName, isDash } from './noteSheet';
import { verifyAll, sheetsOfPlans } from './noteVerify';

export interface PaDsdNote {
  no: number;
  title: string;
  /** 숫자 칸 수 */ cells: number;
  /** 값이 든 숫자 칸 수 */ filled: number;
  /** 0~1, 숫자 칸이 없으면 null */ fill: number | null;
  /** 풋팅 등 「틀림」 */ wrong: number;
  /** 「살펴볼 것」 */ check: number;
}

export interface PaDsdResult {
  docName: string;
  period: { from: string; to: string } | null;
  notes: PaDsdNote[];
}

export function paDsdRead(xml: string): PaDsdResult {
  const used = new Set<string>();
  const notes: PaDsdNote[] = [];
  for (const b of parseNoteBlocks(xml)) {
    const plan = layoutNote(b, sheetName(b.title, used), { keep: true });
    // 줄마다 센다 — 값이 하나도 없는 줄(소제목 · 구분 줄)은 원래 비어 있으니 빼고, 값이 하나라도 있는 줄의
    // 빈 숫자 칸만 「안 채움」으로 본다. 이월한 초안은 전기 칸이 차 있고 당기 칸이 비어 이렇게 잡힌다.
    const rows = new Map<number, { n: number; f: number }>();
    for (const c of plan.cells) {
      if (c.kind !== 'num' && c.kind !== 'input' && c.kind !== 'linked') continue;
      if (c.formula) continue;   // 합계 줄 오른쪽의 검산 수식 칸 — 표 칸이 아니다
      const r = rows.get(c.row) ?? { n: 0, f: 0 };
      r.n += 1;
      if (c.num != null || isDash(c.text ?? '') || (c.text ?? '').trim() !== '') r.f += 1;
      rows.set(c.row, r);
    }
    let cells = 0; let filled = 0;
    for (const r of rows.values()) if (r.f > 0) { cells += r.n; filled += r.f; }
    const r = verifyAll([plan], sheetsOfPlans([plan]));
    notes.push({
      no: b.no, title: b.title, cells, filled,
      fill: cells ? filled / cells : null,
      wrong: r.findings.filter((f) => f.level === '틀림').length,
      check: r.findings.filter((f) => f.level === '살펴볼 것').length,
    });
  }
  return { docName: documentName(xml), period: documentPeriod(xml), notes };
}
