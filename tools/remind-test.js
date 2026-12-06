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
  pick(/\/\* recur-core[\s\S]*?\/\* \/recur-core \*\//),
  'return {HOLIDAYS,rmdNorm,rLabel,offDay,fireOf,nextWork,alertOf,ackKey,ackItem,occsOf,rdNorm,tmOk,addMin,missedOf,missRef,chipDay,chipOccs,chipGroups,bizPrev,nthWd,recNorm,recLabel,recOccs,applyRule,REC_CAP,P};',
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

// ---- v14: 반복 회차 (쉬는 날이면 앞 근무일) ----
const LO = '2026-11-01', HI = '2027-06-30';
const { P } = C;
const R = (o, off = OFF, lo = LO, hi = HI, cap) => C.recOccs(C.recNorm(Object.assign({ from: '2026-11-13', until: '', count: 0, skip: [] }, o)), off, lo, hi, cap);
const occ = (o, off, lo, hi) => R(o, off, lo, hi).list;
const dueOf = (list, k) => (list.find(x => x.occ === k) || {}).due;
// 매주 금: 33회, 성탄절·신정은 목요일로
const fri = occ({ f: 'w', days: [5] });
eq(fri.length, 33, '매주 금 11/13~6/30 33회');
eq(dueOf(fri, '2026-12-25'), '2026-12-24', '성탄절(금) → 12/24(목)');
eq(dueOf(fri, '2027-01-01'), '2026-12-31', '신정(금) → 12/31(목), 해 넘김');
eq(dueOf(fri, '2026-11-20'), '2026-11-20', '평일은 그대로');
// 지정 휴무일(칸 칠하기) 11/27(금) → 11/26(목). 칠하기 끈 지정일은 그대로
eq(dueOf(occ({ f: 'w', days: [5] }, OFF_F), '2026-11-27'), '2026-11-26', '지정 휴무일 → 앞 평일');
eq(dueOf(occ({ f: 'w', days: [5] }, mkOff([], [{ date: '2026-11-27', off: false }])), '2026-11-27'), '2026-11-27', '칠하기 꺼진 지정일은 그대로');
// disabledHol 로 끈 공휴일은 근무일
eq(dueOf(occ({ f: 'w', days: [5] }, mkOff(['2026-12-25'])), '2026-12-25'), '2026-12-25', '꺼 둔 성탄절은 그날');
// 설 연휴: 매주 화 2/9(대체) → 2/5(금)까지 연휴 전체를 넘음. 매월 8일 2/8 → 2/5
eq(dueOf(occ({ f: 'w', days: [2] }), '2027-02-09'), '2027-02-05', '매주 화 2/9 → 설 연휴 넘어 2/5(금)');
eq(dueOf(occ({ f: 'm', md: 8 }), '2027-02-08'), '2027-02-05', '매월 8일 2/8 → 2/5');
// 같은 날로 겹치면 앞 회차만: 매주 월·금, 월 2/8 → 금 2/5(이미 회차)
const mf = occ({ f: 'w', days: [1, 5] });
eq([dueOf(mf, '2027-02-05'), dueOf(mf, '2027-02-08')], ['2027-02-05', undefined], '월·금: 2/8(월)이 2/5와 겹쳐 하나만');
eq(new Set(mf.map(x => x.due)).size, mf.length, '같은 날 회차 없음');
// 매월 1일: 11/1(일) → 10/30은 범위 밖이라 안 만듦, 3/1(삼일절) → 2/26
const m1 = occ({ f: 'm', md: 1, from: '2026-11-01' });
eq(m1[0].occ, '2026-12-01', '11/1 → 10/30(범위 밖) 제외');
eq(dueOf(m1, '2027-03-01'), '2027-02-26', '삼일절 → 2/26(금)');
eq(dueOf(m1, '2027-05-01'), '2027-04-30', '5/1(토 노동절) → 4/30');
// 매월 31일·말일: 없는 달은 말일, 2월 = 28일(일) → 2/26
const m31 = occ({ f: 'm', md: 31 });
eq(m31.map(x => x.occ), ['2026-11-30', '2026-12-31', '2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30'], '매월 31일: 없는 달은 말일');
eq(dueOf(m31, '2027-02-28'), '2027-02-26', '2/28(일) → 2/26(금)');
eq(dueOf(m31, '2027-01-31'), '2027-01-29', '1/31(일) → 1/29(금)');
eq(occ({ f: 'm', md: -1 }).map(x => x.occ), m31.map(x => x.occ), '말일 = 31일과 같은 날');
// 윤년(범위 밖이라 범위를 넓혀 검사): 2028-02 말일 = 29일(화)
eq(occ({ f: 'm', md: -1, from: '2028-01-01' }, OFF, '2028-01-01', '2028-03-31').map(x => x.occ), ['2028-01-31', '2028-02-29', '2028-03-31'], '윤년 2월 29일');
eq(occ({ f: 'm', md: 30, from: '2028-02-01' }, OFF, '2028-01-01', '2028-03-31').map(x => x.occ), ['2028-02-29', '2028-03-30'], '윤년 매월 30일 → 2/29');
// 추석(HOLIDAYS 범위 밖): 쉬는 날을 주입해 검사. 2027-09-14~16(화~목) 연휴 → 매주 수 9/15 → 9/13(월)
const CHU = mkOff([], ['2027-09-14', '2027-09-15', '2027-09-16'].map(date => ({ date, off: true })));
eq(dueOf(occ({ f: 'w', days: [3], from: '2027-09-01' }, CHU, '2027-09-01', '2027-09-30'), '2027-09-15'), '2027-09-13', '추석 연휴(주입) → 앞 월요일');
// N번째 요일: 1월 첫째 금 = 1/1(신정) → 12/31, 둘째 금, 마지막 금
eq(C.nthWd(2027, 0, 1, 5), '2027-01-01', '1월 첫째 금');
eq(C.nthWd(2026, 10, 2, 5), '2026-11-13', '11월 둘째 금');
eq(C.nthWd(2026, 10, -1, 5), '2026-11-27', '11월 마지막 금');
eq(C.nthWd(2026, 11, 4, 4), '2026-12-24', '12월 넷째 목');
eq(dueOf(occ({ f: 'm', nth: 1, wd: 5 }), '2027-01-01'), '2026-12-31', '첫째 금 1/1 → 12/31');
eq(occ({ f: 'm', nth: -1, wd: 5 }, OFF_F)[0], { occ: '2026-11-27', due: '2026-11-26' }, '마지막 금 11/27(지정 휴무) → 11/26');
// 평일 매일: 쉬는 날은 건너뜀(옮기지 않음)
const dd = occ({ f: 'd' });
eq(dd.some(x => x.occ === '2026-12-25' || x.occ === '2026-11-14'), false, '평일 매일: 공휴일·주말 없음');
eq(dd.every(x => x.occ === x.due), true, '평일 매일은 옮기지 않음');
eq(dd.length, 156, '평일 매일 11/13~6/30 회차 수');
// 종료 조건: 횟수 / 날짜 / 둘 다(먼저 닿는 쪽)
eq(occ({ f: 'w', days: [5], count: 3 }).map(x => x.occ), ['2026-11-13', '2026-11-20', '2026-11-27'], '횟수 3');
eq(occ({ f: 'w', days: [5], until: '2026-12-04' }).length, 4, '날짜까지');
eq(occ({ f: 'w', days: [5], until: '2026-12-04', count: 10 }).length, 4, '날짜가 먼저');
eq(occ({ f: 'w', days: [5], until: '2027-12-31' }).length, 33, 'until 이 범위 밖이면 RMAX까지');
// 지운 회차: 다시 안 생김, 횟수는 지우기 전 기준 (10회 중 1개 지우면 9개, 끝에 새로 안 생김)
eq(occ({ f: 'w', days: [5], count: 10, skip: ['2026-11-20'] }).map(x => x.occ).includes('2026-11-20'), false, '지운 회차 제외');
eq(occ({ f: 'w', days: [5], count: 10, skip: ['2026-11-20'] }).length, 9, '횟수는 지우기 전 기준');
// 상한
eq(R({ f: 'd' }, OFF, LO, HI, 100).list.length, 100, '상한 100');
eq(R({ f: 'd' }, OFF, LO, HI, 100).capped, true, '상한 표시');
eq(R({ f: 'd', from: '2026-11-02' }, OFF, LO, '2028-12-31').list.length, C.REC_CAP, '기본 상한 400');
// recNorm / recLabel
eq(C.recNorm({ f: 'w', days: [5, 5, 0, 9, '1'], from: '2026-11-13', skip: ['x', '2026-11-20', '2026-11-20'], count: 3.5 }), { f: 'w', from: '2026-11-13', until: '', count: 0, skip: ['2026-11-20'], days: [5] }, 'recNorm 정리');
eq([C.recNorm({ f: 'w', days: [], from: '2026-11-13' }), C.recNorm({ f: 'x', from: '2026-11-13' }), C.recNorm({ f: 'd' }), C.recNorm({ f: 'm', md: 0, from: '2026-11-13' }), C.recNorm('x')], [null, null, null, null, null], 'recNorm 잘못된 규칙');
eq([{ f: 'd' }, { f: 'w', days: [1, 3] }, { f: 'm', md: 15 }, { f: 'm', md: -1 }, { f: 'm', nth: 2, wd: 5 }, { f: 'm', nth: -1, wd: 1 }].map(C.recLabel), ['평일 매일', '매주 월·수', '매월 15일', '매월 말일', '매월 둘째 금', '매월 마지막 월'], 'recLabel');
// applyRule: 생성 · 재적용 · 지운 회차 · 손으로 옮긴 회차 · 이후 모두 수정
let idn = 0;
const mk = (t, o, d) => Object.assign(JSON.parse(JSON.stringify(t)), { id: 'n' + (++idn), occ: o, due: d, status: 'todo', rMoved: false, rAck: '', rSnz: '' });
const ctx = (today = '2026-11-13', off = OFF) => ({ off, lo: LO, hi: HI, today, mk });
const rule = o => C.recNorm(Object.assign({ f: 'w', days: [5], from: '2026-11-13', until: '', count: 0, skip: [] }, o));
let a = { id: 'a', title: '주간 보고', due: '2026-11-13', status: 'todo', sid: 's1', occ: '2026-11-13', rMoved: false };
let r = C.applyRule([a], 's1', rule(), a, ctx());
eq([r.items.length, r.added], [33, 32], '생성: 템플릿 + 32회');
eq(r.items.filter(i => i.sid === 's1').every(i => i.rec.days[0] === 5 && i.title === '주간 보고'), true, '모든 회차에 규칙·제목');
let items = r.items;
// 한 회차 삭제(skip) → 재적용해도 안 생김
const del1 = items.find(i => i.occ === '2026-12-04'); items = items.filter(i => i !== del1);
const rs = rule({ skip: ['2026-12-04'] });
r = C.applyRule(items, 's1', rs, null, ctx()); items = r.items;
eq([r.added, items.some(i => i.occ === '2026-12-04')], [0, false], '지운 회차 재생성 안 됨');
// 손으로 옮긴 회차는 재적용(공휴일 끄기)에도 그대로, 나머지 미래 회차는 따라감
const mv = items.find(i => i.occ === '2026-11-27'); mv.due = '2026-11-30'; mv.rMoved = true;
const xmas = items.find(i => i.occ === '2026-12-25'); xmas.rAck = '2026-12-20';
r = C.applyRule(items, 's1', rs, null, ctx('2026-11-13', mkOff(['2026-12-25']))); items = r.items;
eq([mv.due, xmas.due, xmas.rAck, r.moved], ['2026-11-30', '2026-12-25', '', 1], '공휴일 끔: 성탄절 회차 12/25로, 확인 초기화, 옮긴 회차 그대로');
// 지난 회차·완료 회차는 그대로
const past = items.find(i => i.occ === '2026-11-13'), done = items.find(i => i.occ === '2027-01-08'); done.status = 'done';
r = C.applyRule(items, 's1', rule({ days: [4], skip: ['2026-12-04'] }), null, ctx('2026-11-20')); items = r.items;
eq([items.includes(past), items.includes(done), items.includes(mv)], [true, true, true], '규칙 변경: 지난·완료·손으로 옮긴 회차는 남음');
eq(items.filter(i => i.sid === 's1' && i.due >= '2026-11-20' && i.status !== 'done' && i !== mv).every(i => P(i.due).getDay() === 4 || i.due === '2027-05-12'), true, '나머지는 목요일(부처님오신날 5/13 → 5/12), 빈 금요일 회차는 지움');
// 이후 모두 수정: anchor 날짜가 새 규칙에 없으면 첫 회차 자리로 옮김
const b = { id: 'b', title: '월례', due: '2026-11-18', status: 'todo', sid: 's2', occ: '2026-11-18', memo: '메모' };
r = C.applyRule([b], 's2', rule({ f: 'm', md: 20, days: undefined, from: '2026-11-18' }), b, ctx());
eq([b.occ, b.due, r.items.length], ['2026-11-20', '2026-11-20', 8], 'anchor 11/18 → 첫 회차 11/20으로, 매월 20일 8회');
eq(r.items.every(i => i.memo === '메모'), true, '새 회차는 템플릿 복사');
// anchor 자리에 이미 회차가 있으면 anchor를 지우고 그 회차를 선택
const c1 = { id: 'c1', due: '2026-11-16', status: 'todo', sid: 's3', occ: '2026-11-16' }, c2 = { id: 'c2', due: '2026-11-20', status: 'todo', sid: 's3', occ: '2026-11-20' };
r = C.applyRule([c1, c2], 's3', rule({ from: '2026-11-16' }), c1, ctx());
eq([r.sel, r.items.includes(c1), r.items.includes(c2)], ['c2', false, true], 'anchor 자리 겹침 → 그 회차 선택');
// 과거 시작: 오늘 이전 회차는 새로 만들지 않음
const d0 = { id: 'd0', due: '2026-11-02', status: 'todo', sid: 's4', occ: '2026-11-02' };
r = C.applyRule([d0], 's4', rule({ days: [1], from: '2026-11-02', count: 4 }), d0, ctx());
eq(r.items.map(i => i.due), ['2026-11-02', '2026-11-16', '2026-11-23'], '오늘 이전 회차(11/9)는 새로 만들지 않음');

// ---- v15 회귀: 데이터 유실 ----
const friR = (from = '2026-11-06', o) => rule(Object.assign({ from }, o));
const build = (r, sid, today = '2026-11-01', off = OFF) => { const a0 = { id: sid + '0', title: 'T', memo: '', checklist: [], links: [], rDates: [], due: r.from, status: 'todo', sid, occ: r.from, rMoved: false }; return C.applyRule([a0], sid, r, a0, ctx(today, off)).items; };
// 1) 이후 모두 바꾸기: 완료·지난 anchor는 지우지도 옮기지도 않고 단일 항목으로
items = build(rule({ days: [1, 3], from: '2026-11-02' }), 'u1');
let an = items.find(i => i.occ === '2026-11-09'); an.status = 'done'; an.memo = '회의록';
items.forEach(i => { if (i.occ >= an.occ) i.sid = 'u1b'; });
r = C.applyRule(items, 'u1b', rule({ days: [3], from: an.occ }), an, ctx('2026-11-20'));
eq([r.items.includes(an), an.due, an.status, an.sid, an.memo], [true, '2026-11-09', 'done', '', '회의록'], '완료한 지난 anchor: 남고 기한 그대로, 단일 항목');
eq(r.items.filter(i => i.sid === 'u1b' && i.due >= '2026-11-20').every(i => P(i.due).getDay() === 3 || i.due === '2027-05-04'), true, '나머지는 수요일(어린이날 → 5/4)');
// 기한 지난 미완료 anchor가 규칙에 있어도 기한을 다시 쓰지 않음
items = build(friR(), 'u2'); an = items.find(i => i.occ === '2026-11-13'); an.due = '2026-11-12'; an.rMoved = true;
r = C.applyRule(items, 'u2', friR(), an, ctx('2026-11-20'));
eq([an.due, an.rMoved, r.items.includes(an)], ['2026-11-12', true, true], '지난 anchor 기한 그대로');
// 진행 중 + 내용 있는 anchor: 겹치는 빈 회차 자리를 이어받음(내용 유지), 겹치는 회차에 내용 있으면 anchor를 단일로 남김
items = build(rule({ days: [1, 3], from: '2026-11-02' }), 'u3');
an = items.find(i => i.occ === '2026-11-23'); an.status = 'doing'; an.memo = '이번 주 안건'; an.checklist = [{ t: '자료', d: true }];
let wed = items.find(i => i.occ === '2026-11-25');
items.forEach(i => { if (i.occ >= an.occ) i.sid = 'u3b'; });
r = C.applyRule(items, 'u3b', rule({ days: [3], from: an.occ }), an, ctx('2026-11-20'));
eq([r.items.includes(an), an.occ, an.due, an.memo, an.status, r.sel, r.items.includes(wed)], [true, '2026-11-25', '2026-11-25', '이번 주 안건', 'doing', an.id, false], '내용 있는 anchor가 빈 수요일 자리를 이어받음');
items = build(rule({ days: [1, 3], from: '2026-11-02' }), 'u4');
an = items.find(i => i.occ === '2026-11-23'); an.status = 'doing'; wed = items.find(i => i.occ === '2026-11-25'); wed.memo = '수요일 메모';
items.forEach(i => { if (i.occ >= an.occ) i.sid = 'u4b'; });
r = C.applyRule(items, 'u4b', rule({ days: [3], from: an.occ }), an, ctx('2026-11-20'));
eq([r.items.includes(an), an.sid, an.due, r.items.includes(wed), wed.memo], [true, '', '2026-11-23', true, '수요일 메모'], '둘 다 내용 있으면 anchor는 단일로 남음');
eq(r.items.filter(i => i.sid === 'u4b').length > 0 && r.items.filter(i => i.sid === 'u4b').every(i => i.title === 'T'), true, 'anchor를 빼도 새 회차는 묶음 sid로');
// 2) 쉬는 날 변경: 진행 중·메모·체크·링크·옮긴 회차는 안 지우고, 지정일을 지우면 제자리로
const OFF_D3 = mkOff([], [{ date: '2026-12-03', off: true }]), OFF_T1 = mkOff([], [{ date: '2026-12-01', off: true }]);
items = build(rule({ f: 'd', from: '2026-11-02' }), 'u5');
const keepers = ['2026-12-03'].map(k => items.find(i => i.occ === k)); keepers[0].status = 'doing';
const lk = items.find(i => i.occ === '2026-12-02'); // 비교용: 빈 회차
r = C.applyRule(items, 'u5', items[0].rec, null, ctx('2026-11-20', OFF_D3)); items = r.items;
eq([items.includes(keepers[0]), keepers[0].due], [true, '2026-12-03'], '평일 매일 + 지정 휴무: 진행 중 회차는 남음');
r = C.applyRule(items, 'u5', items[0].rec, null, ctx('2026-11-20')); items = r.items;
eq([r.added, items.filter(i => i.occ === '2026-12-03').length, items.includes(lk)], [0, 1, true], '지정일 지우면 그대로 하나(중복 안 생김)');
for (const [k, set] of [['memo', i => { i.memo = '중요 메모'; }], ['check', i => { i.checklist = [{ t: 'a', d: true }]; }], ['link', i => { i.links = [{ id: 'l', name: 'x' }]; }], ['moved', i => { i.due = '2026-12-02'; i.rMoved = true; }]]) {
  items = build(rule({ days: [1, 2], from: '2026-11-02' }), 'u6' + k);
  const tue = items.find(i => i.occ === '2026-12-01'); set(tue); const due0 = tue.due;
  r = C.applyRule(items, 'u6' + k, items[0].rec, null, ctx('2026-11-20', OFF_T1)); items = r.items;
  eq([items.includes(tue), tue.due, tue.sid], [true, due0, 'u6' + k], '월·화 + 화 휴무(월과 겹침): ' + k + ' 회차 남음');
  r = C.applyRule(items, 'u6' + k, items[0].rec, null, ctx('2026-11-20')); items = r.items;
  eq([items.filter(i => i.occ === '2026-12-01').length, tue.due], [1, k === 'moved' ? '2026-12-02' : '2026-12-01'], '지정일 지우면 원래대로: ' + k);
}
// 빈 회차는 여전히 지우고 되돌리면 다시 생김
items = build(rule({ days: [1, 2], from: '2026-11-02' }), 'u7');
r = C.applyRule(items, 'u7', items[0].rec, null, ctx('2026-11-20', OFF_T1)); items = r.items;
eq(items.some(i => i.occ === '2026-12-01'), false, '빈 회차는 지움');
r = C.applyRule(items, 'u7', items[0].rec, null, ctx('2026-11-20')); items = r.items;
eq(items.filter(i => i.occ === '2026-12-01').length, 1, '되돌리면 다시 생김');
// 템플릿에서 복사된 메모는 빈 회차로 본다(규칙 변경 시 지워짐)
items = build(rule({ days: [1, 3], from: '2026-11-02' }), 'u8'); items.forEach(i => { i.memo = '공통'; });
r = C.applyRule(items, 'u8', rule({ days: [3], from: '2026-11-02' }), null, ctx('2026-11-20'));
eq(r.items.filter(i => i.due >= '2026-11-20').every(i => P(i.due).getDay() === 3 || i.due === '2027-05-04'), true, '복사된 메모만 있는 월요일 회차는 지움');
// 5) 쉬는 날 때문에 기한이 오늘 이전으로 당겨져도 쉬는 날을 끄면 돌아옴
items = build(friR(), 'u9'); const x4 = items.find(i => i.occ === '2026-12-04');
const OFF34 = mkOff([], [{ date: '2026-12-03', off: true }, { date: '2026-12-04', off: true }]);
C.applyRule(items, 'u9', x4.rec, null, ctx('2026-12-03', OFF34));
eq(x4.due, '2026-12-02', '12/3·12/4 휴무 → 12/2(오늘 이전)');
C.applyRule(items, 'u9', x4.rec, null, ctx('2026-12-03'));
eq(x4.due, '2026-12-04', '휴무 끄면 12/4로 돌아옴');
// 6) 옮긴 회차는 이미 지난 알림을 확인 처리(o.ack)
items = build(friR(), 'u10'); const xm = items.find(i => i.occ === '2026-12-25'); xm.remind = [7, 3, 1, 0];
const now = '2026-12-21 09:00'; C.ackItem(xm, now, true, OFF);
const OFFx = mkOff(['2026-12-25']), ack = { ack: i => C.ackItem(i, now, true, OFFx) };
C.applyRule(items, 'u10', xm.rec, null, Object.assign(ctx('2026-12-21', OFFx), ack));
eq([xm.due, C.alertOf(xm, now, true, OFFx)], ['2026-12-25', null], '성탄절 공휴일 끄기: 12/25로 옮겨도 지난 알림 다시 안 뜸');
// 8) 아주 옛날 시작일(손상)이어도 범위 회차가 다 나옴, 미래 회차 안 지움
eq(R({ f: 'w', days: [5], from: '2020-01-03' }, OFF, LO, HI).list.length, R({ f: 'w', days: [5], from: LO }).list.length, '2020 시작 매주 금 = 11/1 시작과 같음(34회)');
eq(R({ f: 'd', from: '2024-01-01' }, OFF, LO, HI).list.length, R({ f: 'd', from: LO }).list.length, '2024 시작 평일 매일 = 범위 전체');
items = build(friR(), 'u11'); items.forEach(i => { i.rec = rule({ from: "2020-01-03" }); });
const n0 = items.length; r = C.applyRule(items, 'u11', items[0].rec, null, ctx('2026-11-13'));
eq([r.removed.length, r.items.length], [0, n0], '손상 시작일로 재적용해도 회차 그대로');
// 3) 반복 시작 전의 지난 칸에는 알림 칩 없음
const ci = { status: 'todo', due: '2026-11-16', remind: [7, 1], rAck: '', rSnz: '', rec: rule({ from: '2026-11-13' }), sid: 'c', occ: '2026-11-16' };
eq(C.chipGroups(ci, '2026-11-13', true, OFF).map(g => g.f), ['2026-11-13'], '11/9(시작 전 지난 칸) 칩 없음, 11/13 칩은 있음');
eq(C.chipGroups(Object.assign({}, ci, { rec: null, sid: '' }), '2026-11-13', true, OFF).map(g => g.f), ['2026-11-09', '2026-11-13'], '단일 항목은 그대로');

console.log('✓ remind-test ' + n + '개 통과');
