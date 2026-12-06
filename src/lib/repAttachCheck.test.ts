import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assess, buildAttachCheckXlsx, type CheckInput } from './repAttachCheck';
import type { RpPiece } from './repRelated';

const cell = (text: string, col: number, tag = 'TD') => ({ text, tag, col, colspan: 1, rowspan: 1, slot: -1 });
const tbl: RpPiece = { kind: 't', unit: '천원', rows: [[cell('담보제공자산', 0, 'TH'), cell('설정금액', 1, 'TH')], [cell('토지', 0), cell('1,000', 1)]] };
const base = (o: Partial<CheckInput>): CheckInput => ({ company: '가', kind: '외감', fyStart: '2026-01-01', dsd: null, attach: {}, minutes: [], finalAt: null, ...o });
const dsd = (from: '당기DSD' | '전기DSD', pl: CheckInput['dsd'] extends infer D ? D extends { pledges: infer P } ? P : never : never, bills: RpPiece[] = []) =>
  ({ file: 'x.dsd', from, pledges: pl, bills: { notes: bills.length ? ['9. 우발'] : [], pieces: bills } });

test('별첨 판정 — 당기만 채움, 작년은 비움, 제공 없음·견질 없음은 해당없음, 의사록 빈 것·기간 밖', () => {
  const r1 = assess(base({ dsd: dsd('당기DSD', { notes: ['9. 담보'], pieces: [{ kind: 'p', text: '(1) 담보' }, tbl], none: false }), minutes: [{ kind: '이사회', date: '2025-12-20', title: '예산', summary: '', pass: '가결' }] }));
  assert.deepEqual([r1.a1.fill, r1.a2.fill, r1.a5.fill, r1.a5.out], ['채움', '해당없음', '채움', 1]);
  assert.ok(r1.todo.some((t) => /주주총회가 없습니다/.test(t)));
  const r2 = assess(base({ dsd: dsd('전기DSD', { notes: ['9. 담보'], pieces: [tbl], none: false }) }));
  assert.deepEqual([r2.a1.fill, r2.a5.fill], ['비움', '빔']);
  assert.ok(r2.todo.some((t) => /당기 DSD/.test(t)));
  const r3 = assess(base({ dsd: dsd('당기DSD', { notes: [], pieces: [], none: true }) }));
  assert.equal(r3.a1.fill, '해당없음');
  const r4 = assess(base({}));
  assert.deepEqual([r4.dsd, r4.a1.fill, r4.a2.fill], ['없음', '빔', '빔']);
  const r5 = assess(base({ attach: { 1: false, 2: false, 5: false } }));
  assert.deepEqual([r5.a1.fill, r5.a2.fill, r5.a5.fill, r5.todo.length], ['해당없음', '해당없음', '해당없음', 1]);   // DSD 없음만
});

test('점검표 엑셀 — 요약·별첨1·별첨2·별첨5 시트, 표는 칸 그대로', async () => {
  const inputs = [
    base({ company: '가', dsd: dsd('당기DSD', { notes: ['9. 담보'], pieces: [{ kind: 'p', text: '(1) 담보' }, tbl], none: false }), minutes: [{ kind: '주주총회', date: '2026-03-27', title: '재무제표 승인', summary: '', pass: '가결' }] }),
    base({ company: '나' }),
  ];
  const bytes = await buildAttachCheckXlsx(2026, inputs.map(assess), inputs);
  const mod = await import('exceljs');
  const ExcelJS = ((mod as unknown as { default?: unknown }).default ?? mod) as typeof import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(bytes.buffer as ArrayBuffer);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['요약', '별첨1 담보', '별첨2 견질', '별첨5 의사록']);
  const s = wb.getWorksheet('요약')!;
  assert.deepEqual([s.getCell('A5').value, s.getCell('D5').value, s.getCell('A6').value, s.getCell('C6').value], ['가', '채움', '나', '없음']);
  const d = wb.getWorksheet('별첨1 담보')!;
  const vals = (r: number) => (d.getRow(r).values as unknown[]).slice(1).map((v) => v ?? '');
  assert.deepEqual(vals(5).slice(0, 3), ['가', '당기', '「9. 담보」']);
  assert.deepEqual(vals(6).slice(2, 3), ['(1) 담보']);
  assert.deepEqual(vals(8).slice(2, 4), ['담보제공자산', '설정금액']);
  assert.deepEqual(vals(9).slice(2, 4), ['토지', '1,000']);
  assert.equal(wb.getWorksheet('별첨5 의사록')!.getCell('D5').value, '재무제표 승인');
});
