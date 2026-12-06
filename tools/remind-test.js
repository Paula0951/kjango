#!/usr/bin/env node
// 미리알림 날짜 계산 단위 테스트: node tools/remind-test.js
// HTML의 /* remind-core */ 블록과 날짜 헬퍼, HOLIDAYS를 잘라 node에서 실행한다 (브라우저 불필요).
'use strict';
const fs = require('fs'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', '평일업무달력.html'), 'utf8');
const pick = re => { const m = src.match(re); if (!m) throw new Error('못 찾음: ' + re); return m[0]; };
const code = [
  pick(/const pad=[^\n]*\n/), pick(/const K=[^\n]*\n/), pick(/const P=[^\n]*\n/), pick(/const addD=[^\n]*\n/),
  pick(/const HOLIDAYS=\{[\s\S]*?\};/),
  pick(/\/\* remind-core[\s\S]*?\/\* \/remind-core \*\//),
  'return {HOLIDAYS,rmdNorm,rLabel,offDay,fireOf,nextWork,alertOf,ackKey,ackItem,occsOf,rdNorm,tmOk,addMin,missedOf,missRef,chipDay,chipOccs,chipGroups};',
].join('\n');
const C = new Function(code)();

const mkOff = (disabled = [], customs = []) => k => C.offDay(k, x => C.HOLIDAYS[x] && !disabled.includes(x) ? C.HOLIDAYS[x] : null, customs);
const OFF = mkOff();
const FOUNDING = [{ date: '2026-11-27', off: true }];
let n = 0;
const eq = (a, b, msg) => { assert.deepStrictEqual(a, b, msg); n++; };
const f = (due, o, smart = true, off = OFF) => C.fireOf(due, o, smart, off).f;

// 평일: 당기지 않음
eq(f('2026-11-20', 7), '2026-11-13', '금 기한 7일 전 = 금');
eq(f('2026-11-18', 1), '2026-11-17', '수 기한 1일 전 = 화');
// 금·월 겹침: 월 기한의 1일 전(일)·3일 전(금)이 같은 금요일
eq(f('2026-11-16', 1), '2026-11-13', '월 기한 1일 전 → 금');
eq(f('2026-11-16', 2), '2026-11-13', '월 기한 2일 전(토) → 금');
eq(f('2026-11-16', 3), '2026-11-13', '월 기한 3일 전 = 금');
// 스마트 끔: 그대로
eq(f('2026-11-16', 1, false), '2026-11-15', '스마트 끔이면 일요일 그대로');
// 지정일(칸 칠하기) + 주말 연속
const OFF_F = mkOff([], FOUNDING);
eq(f('2026-11-30', 1, true, OFF_F), '2026-11-26', '월 11/30 1일 전 → 창립기념일 금 넘어 목');
eq(f('2026-11-30', 3, true, OFF_F), '2026-11-26', '3일 전(금, 지정일) → 목');
eq(f('2026-11-30', 3, true, mkOff([], [{ date: '2026-11-27', off: false }])), '2026-11-27', '칠하기 꺼진 지정일은 쉬는 날 아님');
// 공휴일
eq(f('2026-12-28', 3), '2026-12-24', '성탄절(금) → 목');
eq(f('2027-01-04', 3), '2026-12-31', '신정(금) → 목');
// 설 연휴: 2/6(토)~2/9(화 대체)
eq(f('2027-02-10', 1), '2027-02-05', '2/9 대체공휴일 → 연휴 전체를 넘어 2/5(금)');
eq(f('2027-02-10', 1, true, mkOff(['2027-02-09'])), '2027-02-09', '2/9를 꺼 두면 그날 알림');
eq(f('2027-02-10', 2, true, mkOff(['2027-02-08'])), '2027-02-08', '2/8을 꺼 두면 2/8(월)');
// 5월 연휴: 5/1(토 노동절) 5/2(일) 5/3(월 대체)
eq(f('2027-05-04', 1), '2027-04-30', '5/3 대체 → 4/30(금)');
eq(f('2027-05-06', 1), '2027-05-04', '어린이날 → 5/4');
// 범위 경계
eq(f('2026-11-02', 1), '2026-10-30', 'RMIN 밖으로 당겨도 계산됨');
eq(f('2026-11-02', 7), '2026-10-26', 'RMIN 이전 7일 전');
eq(f('2027-06-30', 0), '2027-06-30', 'RMAX 당일');
eq(f('2027-06-07', 1), '2027-06-04', '현충일(일) → 금');
// 다음 근무일 (내일 다시)
eq(C.nextWork('2026-11-13', OFF), '2026-11-16', '금 → 월');
eq(C.nextWork('2027-02-05', OFF), '2027-02-10', '설 연휴 넘어 수');
eq(C.nextWork('2026-11-26', OFF_F), '2026-11-30', '지정일·주말 넘어 월');

// alertOf / ackKey
const it = o => Object.assign({ status: 'todo', due: '2026-11-16', remind: [3, 1, 0], rAck: '', rSnz: '' }, o);
const al = (i, today, smart = true, off = OFF) => { const a = C.alertOf(i, today, smart, off); return a && a.n; };
eq(al(it(), '2026-11-12'), null, '발생 전');
eq(al(it(), '2026-11-13'), 1, '금요일에 3·1일 전 합쳐서 한 줄, 가장 늦은 것(1일 전)');
eq(al(it(), '2026-11-13', false), 3, '스마트 끔이면 금요일엔 3일 전만');
const acked = it({ rAck: C.ackKey(it(), '2026-11-13', true, OFF) });
eq(acked.rAck, '2026-11-15', '확인은 당기기 전 날짜로 저장');
eq(al(acked, '2026-11-13'), null, '확인 뒤 사라짐');
eq(al(acked, '2026-11-13', false), null, '확인 뒤 스마트를 꺼도 다시 안 뜸');
eq(al(acked, '2026-11-16'), 0, '당일에 다시');
eq(al(it({ rSnz: '2026-11-16' }), '2026-11-13'), null, '내일 다시: 숨김');
eq(al(it({ rSnz: '2026-11-16' }), '2026-11-16'), 0, '내일 다시: 그날 다시');
eq(al(it({ status: 'done' }), '2026-11-13'), null, '완료면 없음');
eq(al(it(), '2026-11-17'), null, '기한 지나면 없음 (지연 표시가 이어받음)');
eq(al(it({ remind: [] }), '2026-11-13'), null, '알림 없음');
// 이미 지난 날짜로 당겨짐: 오늘 월 11/16, 화 11/17 기한의 3일 전(토 11/14 → 금 11/13)은 지났지만 확인 전이면 보인다
eq(al(it({ due: '2026-11-17', remind: [3] }), '2026-11-16'), 3, '지난 발생일은 열 때 몰아서 보임');
// 새 항목 기본값: 만들 때 지난 발생일은 확인 처리
const nw = it({ due: '2026-11-17', remind: [7, 3, 1, 0] });
nw.rAck = C.ackKey(nw, '2026-11-13', true, OFF);
eq(al(nw, '2026-11-13'), null, '새 항목은 만들자마자 안 뜸');
eq(al(nw, '2026-11-16'), 1, '다음 발생일(1일 전)에 뜸');
// 정규화
eq(C.rmdNorm([3, '7', 7, -1, 61, 1.5, 0, null]), [7, 3, 0], 'rmdNorm');
eq(C.rmdNorm('x'), [], 'rmdNorm 배열 아님');
eq(C.rLabel(0) + '/' + C.rLabel(7), '당일/7일 전', 'rLabel');

// ---- v12: 직접 고른 날짜 · 시각 · 놓친 알림 · 칩 대상 ----
const it2 = o => Object.assign({ status: 'todo', due: '2026-11-20', remind: [], rAck: '', rSnz: '', rAckT: '', rSnzT: '', rTime: '', rDates: [] }, o);
const al2 = (i, now, smart = true) => { const a = C.alertOf(i, now, smart, OFF); return a && a.key; };
// 시각 형식
eq([C.tmOk('09:00'), C.tmOk('9:00'), C.tmOk('24:00'), C.tmOk(null)], ['09:00', '', '', ''], 'tmOk');
eq(C.addMin('2026-11-13 23:55', 10), '2026-11-14 00:05', '10분 뒤 자정 넘김');
eq(C.addMin('2026-11-13', 10), '2026-11-13 00:10', '날짜만이면 00:00 기준');
// rdNorm: 형식·중복·정렬·확인 플래그
eq(C.rdNorm([{ d: '2026-11-18', t: '09:00' }, { d: '2026-11-17' }, { d: '2026-11-18', t: '09:00', a: 1 }, { d: 'x' }, null, { d: '2026-11-16', t: '25:00', a: 1 }]),
  [{ d: '2026-11-16', t: '', a: 1 }, { d: '2026-11-17', t: '' }, { d: '2026-11-18', t: '09:00' }], 'rdNorm');
eq(C.rdNorm('x'), [], 'rdNorm 배열 아님');
// 직접 고른 날짜: 고정(당기지 않음), 'n일 전'은 기한까지 달력일
const cd = it2({ rDates: [{ d: '2026-11-14', t: '' }, { d: '2026-11-18', t: '' }] });
const oc = C.occsOf(cd, true, OFF);
eq(oc.map(o => [o.f, o.n, o.c]), [['2026-11-14', 6, 1], ['2026-11-18', 2, 1]], '직접 날짜: 토요일이어도 그대로, n일 전');
eq(al2(cd, '2026-11-13'), null, '직접 날짜 전엔 없음');
eq(al2(cd, '2026-11-14'), '2026-11-14', '직접 날짜 당일 보임 (종일)');
eq(al2(it2({ rDates: [{ d: '2026-11-21', t: '' }] }), '2026-11-21'), null, '기한 뒤 날짜는 기한이 지나 알림 없음');
// 프리셋 + 직접 날짜 함께: 가장 늦은 것 한 줄
const mix = it2({ remind: [7], rDates: [{ d: '2026-11-16', t: '' }] });
eq(al2(mix, '2026-11-13'), '2026-11-13', '프리셋 7일 전만 발생');
eq(al2(mix, '2026-11-16'), '2026-11-16', '직접 날짜가 더 늦어 그것이 한 줄');
C.ackItem(mix, '2026-11-16 10:00', true, OFF);
eq([mix.rAck, mix.rDates[0].a], ['2026-11-13', 1], '확인: 프리셋은 rAck, 직접 날짜는 a=1');
eq(al2(mix, '2026-11-16 11:00'), null, '확인 뒤 둘 다 사라짐');
// 시각: 항목 시각 rTime 은 스마트로 당겨도 유지
const tm = it2({ due: '2026-11-16', remind: [1], rTime: '09:00' });
eq(C.occsOf(tm, true, OFF)[0].at, '2026-11-13 09:00', '당겨도 시각 유지');
eq(al2(tm, '2026-11-13'), null, '날짜만 비교하면 시각 알림은 아직');
eq(al2(tm, '2026-11-13 08:59'), null, '08:59 아직');
eq(al2(tm, '2026-11-13 09:00'), '2026-11-15 09:00', '09:00 발생, 키는 원래 날짜+시각');
C.ackItem(tm, '2026-11-13 09:05', true, OFF);
eq([tm.rAck, tm.rAckT], ['2026-11-15', '09:00'], '확인 키 날짜+시각 분리 저장');
eq(al2(tm, '2026-11-13 12:00'), null, '확인 뒤 안 뜸');
tm.rTime = '15:00';
eq(al2(tm, '2026-11-13 15:00'), '2026-11-15 15:00', '시각을 바꾸면 같은 날 새 시각에 다시 (날짜+시각 구분)');
// 구버전 rAck(날짜만) = 그날 전체 확인
eq(al2(it2({ due: '2026-11-16', remind: [1], rTime: '09:00', rAck: '2026-11-15' }), '2026-11-13 10:00'), null, '날짜만 있는 확인은 그날 전체');
// 직접 날짜 + 시각
const cdt = it2({ rDates: [{ d: '2026-11-13', t: '14:30' }] });
eq(al2(cdt, '2026-11-13 14:29'), null, '직접 날짜 시각 전');
eq(al2(cdt, '2026-11-13 14:30'), '2026-11-13 14:30', '직접 날짜 시각 도달');
// 10분 뒤 스누즈 (시각까지)
const sz = it2({ rDates: [{ d: '2026-11-13', t: '09:00' }], rSnz: '2026-11-13', rSnzT: '09:10' });
eq(al2(sz, '2026-11-13 09:09'), null, '10분 뒤: 숨김');
eq(al2(sz, '2026-11-13 09:10'), '2026-11-13 09:00', '10분 뒤: 다시');
// 놓친 알림: 알릴 시점(또는 스누즈 끝)이 페이지 연 시점보다 앞
const o9 = C.occsOf(cdt, true, OFF)[0];
eq(C.missedOf(o9, cdt, '2026-11-13 15:00'), true, '14:30 알림을 15:00에 열면 놓친 알림');
eq(C.missedOf(o9, cdt, '2026-11-13 14:00'), false, '열어 둔 채 14:30이 되면 놓친 것 아님');
eq(C.missedOf(C.occsOf(sz, true, OFF)[0], sz, '2026-11-13 09:05'), false, '스누즈 끝이 연 시점 뒤면 놓친 것 아님');
// 칩 대상 날짜: 알릴 날짜(당긴 날짜), 주말이면 칩 없음, 확인·기한 지남은 dim, 완료면 없음
const ch = it2({ due: '2026-11-16', remind: [3, 1], rDates: [{ d: '2026-11-14', t: '' }, { d: '2026-11-12', t: '10:00', a: 1 }] });
eq(C.chipOccs(ch, '2026-11-13', true, OFF).map(o => [o.f, o.dim]), [['2026-11-13', false], ['2026-11-13', false], ['2026-11-12', true]], '칩: 금요일 2개(당김), 토요일 직접 날짜는 칩 없음, 확인한 것 dim');
eq(C.chipOccs(ch, '2026-11-13', false, OFF).map(o => o.f), ['2026-11-13', '2026-11-12'], '스마트 끔: 일요일(1일 전)은 칩 없음');
eq(C.chipOccs(Object.assign({}, ch, { status: 'done' }), '2026-11-13', true, OFF), [], '완료면 칩 없음');
eq(C.chipOccs(ch, '2026-11-17', true, OFF).every(o => o.dim), true, '기한 지나면 모두 dim');
eq([C.chipDay('2026-11-14'), C.chipDay('2026-11-16')], [null, '2026-11-16'], 'chipDay');
// 칸마다 항목당 칩 하나 (같은 날로 당겨진 알림 합침), 기한 칸은 칩 없음
const gr = it2({ due: '2026-11-16', remind: [7, 3, 1, 0], rTime: '09:00', rDates: [{ d: '2026-11-12', t: '' }] });
eq(C.chipGroups(gr, '2026-11-13', true, OFF).map(g => [g.f, g.occs.length, g.t, g.dim]), [['2026-11-09', 1, '09:00', false], ['2026-11-12', 1, '', false], ['2026-11-13', 2, '09:00', false]], '칩 묶음: 금요일 3·1일 전 합침, 당일(기한 칸) 제외');
C.ackItem(gr, '2026-11-13 10:00', true, OFF);
eq(C.chipGroups(gr, '2026-11-13', true, OFF).map(g => g.dim), [true, true, true], '모두 확인하면 dim');

// 없는 날짜(2/30)는 직접 날짜로 통과 못 함
eq(C.rdNorm([{ d: '2026-02-30' }, { d: '2026-11-13', t: '' }, { d: '2026-13-01' }]).map(r => r.d), ['2026-11-13'], 'rdNorm: 없는 날짜 제외');
// 절전 복귀: 마지막 tick 이 3분 넘게 비면 그 사이 알림은 놓친 것, 정상 tick 이면 새 알림
eq(C.missRef('2026-11-13 09:00', null, '2026-11-13 09:00'), '2026-11-13 09:00', 'tick 없으면 연 시점');
eq(C.missedOf(o9, cdt, C.missRef('2026-11-13 09:00', '2026-11-13 14:29', '2026-11-13 14:30')), false, '정상 tick: 14:30 알림은 새 알림');
eq(C.missedOf(o9, cdt, C.missRef('2026-11-13 09:00', '2026-11-13 13:00', '2026-11-13 16:00')), true, '절전 복귀: 14:30 알림은 놓친 알림');
eq(C.missedOf(o9, cdt, C.missRef('2026-11-13 09:00', '2026-11-13 14:27', '2026-11-13 14:30')), false, '3분 이내 간격은 정상');
// 확인함 / 기한 지남 구분
eq(C.chipOccs(ch, '2026-11-17', true, OFF).map(o => o.acked), [false, false, true], '기한 지난 미확인은 acked 아님');
eq(C.chipGroups(ch, '2026-11-17', true, OFF).map(g => [g.dim, g.acked]), [[true, true], [true, false]], '묶음: 지연 미확인 dim·acked 아님');

console.log('✓ remind-test ' + n + '개 통과');
