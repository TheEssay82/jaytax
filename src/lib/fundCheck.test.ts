// PEF·유한회사 문구·대사 점검(fundCheck) — 2026-12-14 검토지침 7장
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fundChecks } from './fundCheck';
import type { FsLine } from './fsParse';

const NOTES = (body: string) => `<TITLE ATOC="Y">주 석</TITLE><P>1. 일반사항&amp;cr;당사는 기관전용 사모집합투자기구입니다.</P>${body}<TITLE>외부감사 실시내용</TITLE>`;
const OP = (b: string) => `<P>우리의 의견으로는 별첨된 회사의 재무제표는 ${b}에 따라, 중요성의 관점에서 공정하게 표시하고 있습니다.</P>`;
const MG = (b: string) => `<P>경영진은 ${b}에 따라 이 재무제표를 작성하고 공정하게 표시할 책임이 있으며</P>`;

test('일반 회사에는 아무 말도 하지 않는다', () => {
  const xml = OP('일반기업회계기준') + MG('기업회계기준서 제5003호') + '<TITLE>주 석</TITLE><P>1. 일반사항</P><P>경영참여형</P>';
  assert.equal(fundChecks(xml, [], [], true).length, 0);
});

test('감사의견과 경영진 책임 작성기준이 다르면 틀림', () => {
  const xml = OP('기업회계기준서 제5003호(집합투자기구)') + MG('일반기업회계기준') + NOTES('');
  const f = fundChecks(xml, [], [], false);
  assert.equal(f.length, 1);
  assert.equal(f[0].level, '틀림');
  assert.match(f[0].says, /5003호.*일반기업회계기준/);
});

test('개편 전 조문·명칭과 (우) 오기를 찾는다', () => {
  const xml = OP('기업회계기준서 제5003호') + MG('기업회계기준서 제5003호') + NOTES(
    '<P>자본시장법시행령 제271조 제19항 제7호에서 제249조의12 제1항 제1호 또는 기관투자형 사모집합투자기구</P><TABLE><TR><TD>이니어스인프라하(우)</TD></TR></TABLE>');
  const f = fundChecks(xml, [], [], false);
  assert.equal(f.filter((x) => x.level === '틀림').length, 3);
  assert.equal(f.filter((x) => /\(유\)/.test(x.says)).length, 1);
});

test('유한회사 보고서의 시행령 제271조의19 는 회계 근거가 아니다', () => {
  const xml = OP('일반기업회계기준') + MG('일반기업회계기준') + NOTES('<P>일반기업회계기준 제31장 및 자본시장법 시행령 제271조의19 제7항에 따라</P>');
  const f = fundChecks(xml, [], [], false);
  assert.equal(f.length, 1);
  assert.match(f[0].says, /유한회사/);
});

test('자본변동표 열 이름이 재무상태표 과목과 다르면 살펴볼 것', () => {
  const fs: FsLine[] = [{ statement: '재무상태표', label: 'II.결손금', notes: [], level: 0, at: 0 }];
  const xml = OP('기업회계기준서 제5003호') + '<TABLE><TR><TD>자 본 변 동 표</TD></TR></TABLE><TABLE><TR><TH>과 목</TH><TH>원 본</TH><TH>이익잉여금</TH><TH>총 계</TH></TR></TABLE>' + NOTES('');
  const f = fundChecks(xml, fs, [], false);
  assert.equal(f.length, 1);
  assert.match(f[0].says, /이익잉여금.*결손금/);
});

test('기준가격 주석 순자산 ↔ 재무상태표, 기준가격 재계산', () => {
  const fs: FsLine[] = [{ statement: '재무상태표', label: '자 본 총 계', notes: [], level: 0, at: 0, cur: 33_919_149_315 }];
  const cell = (text: string, col: number) => ({ slot: 0, text, tag: 'TD', col, colspan: 1, rowspan: 1 });
  const blocks = [{
    no: 7, title: '기준가격', blocks: [{
      kind: 'table' as const, unit: '원', rows: [
        [cell('구 분', 0), cell('당 기 말', 1)],
        [cell('순자산', 0), cell('33,319,149,315', 1)],
        [cell('총출자좌수', 0), cell('35,715,000,000', 1)],
        [cell('기준가격', 0), cell('0.9497', 1)],
      ],
    }],
  }];
  const xml = OP('기업회계기준서 제5003호') + NOTES('');
  const f = fundChecks(xml, fs, blocks, true);
  assert.equal(f.length, 2);
  assert.ok(f.every((x) => x.kind === '대사'));
  assert.equal(fundChecks(xml, fs, blocks, false).length, 0);   // 엑셀 갈래는 숫자를 보지 않는다
});
