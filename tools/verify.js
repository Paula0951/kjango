#!/usr/bin/env node
// 검증 스크립트: node tools/verify.js <shot-dir-name>
// 1) <script> 문법 검사  2) 1440×900 / 1280×720 / 400×800 스크린샷 + 콘솔 에러 수집
// 3) 키보드 흐름(칸 이동 → Enter → 모달 Tab 순환 → Esc → 포커스 복귀)  4) 구버전 localStorage 주입
// 네트워크는 차단(오프라인), 시계는 2026-11-13 10:00(Asia/Seoul)로 고정.
'use strict';
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const HTML = path.join(ROOT, '평일업무달력.html');
const name = process.argv[2] || 'adhoc';
const OUT = path.join(ROOT, 'shots', name);
fs.mkdirSync(OUT, { recursive: true });

// 1) syntax
const src = fs.readFileSync(HTML, 'utf8');
const m = src.match(/<script>([\s\S]*?)<\/script>/);
const tmp = path.join(require('os').tmpdir(), 'cal-script-check.js');
fs.writeFileSync(tmp, m[1]);
execFileSync(process.execPath, ['--check', tmp], { stdio: 'inherit' });
console.log('✓ node --check');

const URL_ = 'file://' + HTML;
const CLOCK = new Date('2026-11-13T10:00:00+09:00');
const LEGACY = JSON.stringify({
  items: [
    { id: 'a1', title: '구버전 항목', due: '2026-11-12', status: 'todo', priority: 'high' },
    { id: 'a2', title: '필드 누락', due: '2026-11-16' },
    { id: 'a3', title: '완료', due: '2026-11-10', status: 'done', tags: ['보고'] },
    null, { id: 'bad' },
  ],
  customs: [{ id: 'c', date: '2026-11-20', name: '휴가', color: '#7c4dff', off: true }],
  style: { fontSize: 13 }, wp: { bg: '#1f2a36' },
});

const errors = [];
(async () => {
  const browser = await chromium.launch();
  async function newPage(vp, storage) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
    await ctx.setOffline(true);
    await ctx.route(/^(?!file:)/, r => r.abort());
    const page = await ctx.newPage();
    await page.clock.install({ time: CLOCK });
    page.on('console', msg => { if (msg.type() === 'error') errors.push(`[${vp.width}] console: ${msg.text()}`); });
    page.on('pageerror', e => errors.push(`[${vp.width}] pageerror: ${e.message}`));
    // 첫 로드에만 주입 (새로고침 뒤에는 앱이 저장한 값을 그대로 본다)
    if (storage) await page.addInitScript(s => { try { if (!sessionStorage.getItem('inj')) { localStorage.setItem('weekday-cal-v1', s); sessionStorage.setItem('inj', '1'); } } catch (e) {} }, storage);
    await page.goto(URL_);
    await page.waitForTimeout(150);
    return { ctx, page };
  }

  // 2) screenshots
  for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 400, height: 800 }]) {
    const { ctx, page } = await newPage(vp);
    const tag = vp.width + 'x' + vp.height;
    await page.screenshot({ path: path.join(OUT, `main-${tag}.png`) });
    const chip = page.locator('.cell.tnow .chip').first();
    if (await chip.count()) {
      await chip.click();
      await page.waitForTimeout(80);
      await page.screenshot({ path: path.join(OUT, `detail-${tag}.png`) });
    }
    await ctx.close();
  }
  console.log('✓ screenshots →', path.relative(ROOT, OUT));

  // 3) keyboard
  {
    const { ctx, page } = await newPage({ width: 1440, height: 900 });
    const act = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.dataset.day || a.id || a.className || a.tagName) : null; });
    let found = false;
    for (let i = 0; i < 120; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => document.activeElement.classList.contains('cell'))) { found = true; break; }
    }
    if (!found) errors.push('keyboard: Tab으로 날짜 칸에 도달 못함');
    const start = await act();
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
    const back = await act();
    if (start !== back) errors.push(`keyboard: 화살표 왕복 후 포커스 불일치 ${start} → ${back}`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(80);
    if (await page.locator('#ov').isHidden()) errors.push('keyboard: Enter로 일 모달 안 열림');
    for (let i = 0; i < 25; i++) {
      await page.keyboard.press(i % 7 === 6 ? 'Shift+Tab' : 'Tab');
      const inside = await page.evaluate(() => document.getElementById('modal').contains(document.activeElement));
      if (!inside) { errors.push('keyboard: Tab이 모달 밖으로 나감'); break; }
    }
    await page.keyboard.press('Escape');
    // ⓘ에 포커스가 있으면 첫 Esc는 툴팁만 닫는다(WCAG 1.4.13) → 한 번 더
    if (await page.locator('#ov').isVisible()) {
      if (!(await page.evaluate(() => document.activeElement.classList.contains('ti')))) errors.push('keyboard: Esc로 모달이 안 닫힘');
      await page.keyboard.press('Escape');
    }
    await page.waitForTimeout(50);
    if (await page.locator('#ov').isVisible()) errors.push('keyboard: 두 번째 Esc에도 모달이 안 닫힘');
    const after = await act();
    if (after !== start) errors.push(`keyboard: Esc 후 포커스 ${after} (기대 ${start})`);
    console.log(`  keyboard: start=${start} after-esc=${after}`);
    await ctx.close();
  }

  // 4) legacy data
  {
    const { ctx, page } = await newPage({ width: 1440, height: 900 }, LEGACY);
    const n = await page.locator('#grid .chip').count();
    const fs_ = await page.evaluate(() => document.documentElement.style.getPropertyValue('--fs'));
    if (n < 2) errors.push('legacy: 구버전 항목이 렌더되지 않음 (' + n + ')');
    console.log(`  legacy: chips=${n} --fs=${fs_}`);
    await page.screenshot({ path: path.join(OUT, 'legacy-1440x900.png') });
    await ctx.close();
  }

  // 5) 미리알림 (V1): 배너·탭 제목·칩·모달 확인/내일 다시/완료·스마트 알림·자정 넘김
  {
    const T = '평일 업무 달력';
    const item = o => Object.assign({ id: 'r1', title: '감사 자료', due: '2026-11-20', status: 'todo', priority: 'normal', assignees: ['나'], tags: ['보고'], memo: '', checklist: [], links: [], remind: [7, 3, 1, 0], rAck: '', rSnz: '' }, o);
    const store = (items, style) => JSON.stringify({ items, customs: [], disabledHol: [], style: style || {} });
    const check = (c, msg) => { if (!c) errors.push('remind: ' + msg); };
    const bannerTxt = p => p.evaluate(() => { const b = [...document.querySelectorAll('#banner .banner')].find(x => x.textContent.includes('알림')); return b ? b.textContent : ''; });
    const stored = p => p.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).items.find(i => i.id === 'r1'));

    // 구버전 데이터: 알림 없음, 필드 기본값
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, LEGACY);
      check(!(await bannerTxt(page)), '구버전 데이터에 알림 배너가 뜸');
      check((await page.title()) === T, '구버전 데이터 탭 제목 ' + (await page.title()));
      await ctx.close();
    }
    // 11/13: 11/20 기한 7일 전 → 배너, 제목, 칩
    let saved;
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item()]));
      const bt = await bannerTxt(page);
      check(/알림 1건/.test(bt), '배너 문구 ' + bt);
      check((await page.title()) === '(1) ' + T, '탭 제목 ' + (await page.title()));
      const chipBell = await page.locator('.cell[data-day="2026-11-20"] .rmd').textContent().catch(() => '');
      check(chipBell === 'D-7', '칩 표시 ' + chipBell);
      await page.screenshot({ path: path.join(OUT, 'remind-banner-1440.png') });
      // 키보드: 보기 → 모달(첫 확인 버튼) → Esc → 보기로 복귀
      await page.locator('#banner [data-act=remind]').focus();
      await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      check(await page.evaluate(() => document.activeElement.dataset.act === 'rack'), '모달 열면 확인 버튼에 포커스');
      await page.screenshot({ path: path.join(OUT, 'remind-modal-1440.png') });
      await page.keyboard.press('Escape'); await page.waitForTimeout(60);
      check(await page.evaluate(() => document.activeElement.dataset.act === 'remind'), 'Esc 후 보기 버튼으로 포커스 복귀');
      await page.locator('#banner [data-act=remind]').click();
      await page.locator('[data-act=rack]').click(); await page.waitForTimeout(60);
      check(await page.locator('#modal .empty').isVisible(), '확인 후 빈 상태');
      check((await page.title()) === T, '확인 후 탭 제목 원래대로');
      saved = await stored(page);
      check(saved.rAck === '2026-11-13', '확인 저장 rAck=' + saved.rAck);
      await page.reload(); await page.waitForTimeout(150);
      check(!(await bannerTxt(page)), '새로고침 뒤 다시 뜸');
      // 상세 패널: 기한 변경 → rAck 초기화
      await page.locator('.cell[data-day="2026-11-20"] .chip').first().click();
      await page.screenshot({ path: path.join(OUT, 'remind-detail-1440.png') });
      await page.fill('#d-due', '2026-11-27'); await page.waitForTimeout(250);
      const moved = await stored(page);
      check(moved.rAck === '' && moved.due === '2026-11-27', '기한 변경 후 rAck 초기화');
      await ctx.close();
    }
    // 11/17: D-3로 다시 → 내일 다시(11/18) → 완료
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ rAck: saved.rAck })]));
      await page.clock.setFixedTime(new Date('2026-11-17T10:00:00+09:00'));
      await page.reload(); await page.waitForTimeout(150);
      check(/알림 1건/.test(await bannerTxt(page)), '11/17 다시 나타남');
      await page.locator('#banner [data-act=remind]').click();
      check((await page.locator('.arow .ndd').textContent()) === 'D-3', '11/17은 D-3');
      await page.locator('[data-act=rsnz]').click(); await page.waitForTimeout(60);
      check((await stored(page)).rSnz === '2026-11-18', '내일 다시 = 11/18');
      await page.keyboard.press('Escape');
      await page.clock.setFixedTime(new Date('2026-11-18T10:00:00+09:00'));
      await page.reload(); await page.waitForTimeout(150);
      check(/알림 1건/.test(await bannerTxt(page)), '11/18 다시 나타남');
      await page.locator('#banner [data-act=remind]').click();
      await page.locator('[data-act=rdone]').click(); await page.waitForTimeout(60);
      check((await stored(page)).status === 'done', '완료 처리');
      check(!(await bannerTxt(page)), '완료 후 배너 사라짐');
      await ctx.close();
    }
    // 스마트 알림: 월 11/16 기한 1일 전 → 금 11/13. 끄면 오늘 알림 없음
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ due: '2026-11-16', remind: [1] })]));
      check(/알림 1건/.test(await bannerTxt(page)), '스마트 켬: 금요일 알림');
      // 빠른 추가로 만든 항목: 기본 알림 적용, 이미 지난 발생일은 띄우지 않음, 상세 패널이 바로 열림
      await page.fill('#qa', '11/17 신규 항목'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      const nw = await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).items.find(i => i.title === '신규 항목'));
      check(nw && nw.remind.join() === '7,3,1,0' && nw.rAck === '2026-11-14', '새 항목 기본 알림 ' + JSON.stringify(nw && [nw.remind, nw.rAck]));
      check(/알림 1건/.test(await bannerTxt(page)), '새 항목이 만들자마자 배너에 뜸');
      await page.locator('.cell[data-day="2026-11-17"] .chip').first().click();
      check(await page.locator('#d-rml').count() === 1, '빠른 추가 항목의 상세 패널이 안 열림');
      await page.locator('.cell[data-day="2026-11-16"] .chip').first().click();
      const line = await page.locator('#d-rml').textContent();
      check(line === '1일 전 · 11/13(금)로 당김', '상세 알림 줄 ' + line);
      await page.locator('[data-act=settings][data-tab=days]').click();
      await page.locator('#tab-remind').click();
      await page.screenshot({ path: path.join(OUT, 'remind-settings-1440.png') });
      await page.locator('#s-smart').uncheck(); await page.waitForTimeout(60);
      check(!(await bannerTxt(page)), '스마트 끔: 금요일 알림 없음');
      check((await page.locator('#d-rml').textContent()) === '1일 전 · 11/15(일)', '스마트 끔 상세 줄');
      await ctx.close();
    }
    // 설정 보존: 저장된 smartRemind/remindPreset, 백업 내보내기·불러오기
    {
      const st = { smartRemind: false, remindPreset: [3] };
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ due: '2026-11-16', remind: [1] })], st));
      check(!(await bannerTxt(page)), '저장된 스마트 끔이 적용 안 됨');
      await page.fill('#qa', '11/24 기본값 확인'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      const q = await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).items.find(i => i.title === '기본값 확인'));
      check(q && q.remind.join() === '3', '저장된 기본 알림이 새 항목에 적용 안 됨 ' + JSON.stringify(q && q.remind));
      await page.locator('[data-act=settings][data-tab=days]').click();
      await page.locator('#tab-remind').click();
      check(!(await page.locator('#s-smart').isChecked()), '설정 탭 스마트 체크 상태');
      await page.locator('#tab-data').click();
      const out = await page.locator('#bk-out').inputValue();
      check(/"smartRemind":false/.test(out) && /"remindPreset":\[3\]/.test(out), '백업 내보내기에 알림 설정 없음');
      // 기본값으로 지운 뒤 백업을 다시 불러오면 설정이 돌아온다
      await page.locator('[data-act=armreset]').click(); await page.locator('[data-act=reset]').click();
      check(await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).style.smartRemind === true), '모두 지우기 후 기본값(켬)');
      await page.fill('#bk-in', out);
      await page.locator('[data-act=armimp]').click(); await page.locator('[data-act=imp]').click(); await page.waitForTimeout(60);
      const s2 = await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).style);
      check(s2.smartRemind === false && JSON.stringify(s2.remindPreset) === '[3]', '불러오기 후 알림 설정 ' + JSON.stringify(s2));
      await ctx.close();
    }
    // 자정 넘김: 월 23:59에 연 탭, 화 11/17이 1일 전 → 다음 날 1분 확인/visibilitychange로 갱신
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ due: '2026-11-18', remind: [1] })]));
      await page.clock.setFixedTime(new Date('2026-11-16T23:59:00+09:00'));
      await page.reload(); await page.waitForTimeout(150);
      check(!(await bannerTxt(page)), '자정 전엔 알림 없음');
      await page.clock.setFixedTime(new Date('2026-11-17T00:01:00+09:00'));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForTimeout(60);
      check(/알림 1건/.test(await bannerTxt(page)), '자정 넘긴 뒤 알림 갱신');
      check(await page.locator('.cell.tnow[data-day="2026-11-17"]').count() === 1, '자정 넘긴 뒤 오늘 칸 갱신');
      await ctx.close();
    }
    // 375px: 배너·모달·상세 패널
    {
      const { ctx, page } = await newPage({ width: 375, height: 812 }, store([item(), item({ id: 'r2', title: '아주 긴 제목의 분기 보고서 초안 검토', due: '2026-11-16', remind: [1], priority: 'high' })]));
      await page.screenshot({ path: path.join(OUT, 'remind-banner-375.png') });
      await page.locator('#banner [data-act=remind]').click();
      await page.screenshot({ path: path.join(OUT, 'remind-modal-375.png') });
      const over = await page.evaluate(() => [...document.querySelectorAll('#modal .arow button')].filter(b => { const r = b.getBoundingClientRect(); return r.right > innerWidth || r.left < 0; }).length);
      check(over === 0, '375px 모달 버튼이 화면 밖 ' + over);
      await ctx.close();
    }
    console.log('  remind: V1 시나리오 실행');

    // ---- V12: 미니 달력으로 알림일 추가 → 칩 → hover 내용 → 클릭하면 상세 → 시각 알림 팝업 → 10분 뒤/확인 ----
    const inView = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); if (!e || e.hidden) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }, sel);
    for (const vp of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      const tag = vp.width;
      const { ctx, page } = await newPage(vp, store([item({ remind: [] })]));
      check(await page.locator('.rchip').count() === 0, `[${tag}] 알림 없는데 칩`);
      await page.locator('.cell[data-day="2026-11-20"] .chip').first().click();
      await page.locator('#detail [data-act=rmcal]').click();
      check(await inView(page, '#mcal'), `[${tag}] 미니 달력이 화면 밖/잘림`);
      check(await page.evaluate(() => document.activeElement.closest('#mcal') !== null), `[${tag}] 미니 달력 열면 날짜에 포커스`);
      check(await page.locator('#mcal [data-day="2026-11-23"][aria-disabled=true]').count() === 1, `[${tag}] 기한 뒤 날짜가 비활성 아님`);
      await page.locator('#mcal [data-day="2026-11-18"]').click(); await page.waitForTimeout(60);
      check(JSON.stringify((await stored(page)).rDates) === '[{"d":"2026-11-18","t":""}]', `[${tag}] 직접 날짜 저장 ` + JSON.stringify((await stored(page)).rDates));
      check(await page.locator('#mcal [data-day="2026-11-18"][aria-pressed=true]').count() === 1, `[${tag}] 고른 날짜 표시`);
      await page.screenshot({ path: path.join(OUT, `remind2-mcal-${tag}.png`) });
      // 키보드: 화살표로 이동 → Enter로 추가 → Esc로 닫고 + 버튼으로 복귀
      await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      check(((await stored(page)).rDates || []).some(r => r.d === '2026-11-19'), `[${tag}] 키보드로 11/19 추가`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(40);
      check(await page.locator('#mcal').isHidden(), `[${tag}] Esc로 미니 달력 닫힘`);
      check(await page.evaluate(() => document.activeElement.dataset.act === 'rmcal'), `[${tag}] Esc 후 + 버튼으로 포커스`);
      check(await page.locator('#detail').isVisible(), `[${tag}] 미니 달력 Esc가 상세 패널까지 닫음`);
      check((await page.locator('#d-rdl').textContent()).includes('11/18(수) · 2일 전'), `[${tag}] 상세 직접 날짜 줄 ` + (await page.locator('#d-rdl').textContent()));
      await page.locator('#d-rdl [data-act=rdel]').nth(1).click(); await page.waitForTimeout(40);
      check((await stored(page)).rDates.length === 1, `[${tag}] 직접 날짜 개별 삭제`);
      await page.screenshot({ path: path.join(OUT, `remind2-detail-${tag}.png`) });
      await page.keyboard.press('Escape'); await page.waitForTimeout(40);
      if (await page.locator('#detail').isVisible()) await page.locator('#detail [data-act=closed]').click();
      // 칩: 11/18 칸에 종 칩, hover(데스크톱) 또는 포커스 → 팝오버, 클릭 → 상세
      const rc = page.locator('.cell[data-day="2026-11-18"] .rchip');
      check(await rc.count() === 1, `[${tag}] 11/18 알림 칩 없음`);
      if (tag === 1440) {
        await rc.hover(); await page.waitForTimeout(40);
        const pt = await page.locator('#rpop').textContent().catch(() => '');
        check(/감사 자료/.test(pt) && /2일 전/.test(pt) && /기한 11월 20일 \(금\)/.test(pt), '팝오버 내용 ' + pt);
        check(await inView(page, '#rpop'), '팝오버가 화면 밖');
        await page.screenshot({ path: path.join(OUT, 'remind2-chip-hover-1440.png') });
        await rc.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      } else {
        await page.screenshot({ path: path.join(OUT, 'remind2-chip-375.png') });
        await rc.click(); await page.waitForTimeout(60);
      }
      check((await page.locator('#d-title').inputValue().catch(() => '')) === '감사 자료', `[${tag}] 칩 클릭으로 상세가 안 열림`);
      await ctx.close();
    }
    // 시각 알림: 10:00에 열고 10:01 알림 → 팝업(알림) → 10분 뒤 → 10:11 다시 → 확인
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ remind: [], rDates: [{ d: '2026-11-13', t: '10:01' }] })]));
      check(await page.locator('#rpu').isHidden(), '시각 전인데 팝업');
      // 숨은 탭으로 가정 → 팝업이 뜨면 탭 제목이 [알림]과 번갈아 보인다
      await page.evaluate(() => Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }));
      await page.clock.runFor(61500); await page.waitForTimeout(60);
      check((await page.title()).startsWith('[알림] '), '숨은 탭 제목 깜빡임 ' + (await page.title()));
      check((await page.locator('#rlive').textContent()).includes('감사 자료'), '스크린리더 알림 문구');
      await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
      check((await page.title()) === '(1) ' + T, '돌아오면 깜빡임 멈춤 ' + (await page.title()));
      await page.clock.runFor(28500); await page.waitForTimeout(60);
      check(await page.locator('#rpu').isVisible(), '10:01 팝업이 안 뜸');
      check((await page.locator('#rpu-h').textContent()) === '알림', '팝업 제목 ' + (await page.locator('#rpu-h').textContent().catch(() => '')));
      const meta = await page.locator('#rpu .rpr .meta').textContent();
      check(/2026|11월 20일/.test(meta) && /10:01/.test(meta) && /D-7/.test(meta), '팝업 내용 ' + meta);
      check(await inView(page, '#rpu'), '팝업이 화면 밖');
      check(/알림 1건/.test(await bannerTxt(page)), '시각 알림 뒤 배너 갱신');
      await page.screenshot({ path: path.join(OUT, 'remind2-popup-1440.png'), animations: 'disabled' });
      await page.locator('#rpu [data-act=psnz10]').click(); await page.waitForTimeout(60);
      const s1 = await stored(page);
      check(s1.rSnz === '2026-11-13' && s1.rSnzT === '10:11', '10분 뒤 저장 ' + s1.rSnz + ' ' + s1.rSnzT);
      check(await page.locator('#rpu').isHidden(), '10분 뒤 누르면 팝업 닫힘');
      await page.clock.runFor(10 * 60000); await page.waitForTimeout(60);
      check(await page.locator('#rpu').isVisible(), '10분 뒤 다시 안 뜸');
      await page.locator('#rpu [data-act=pack]').click(); await page.waitForTimeout(60);
      check((await stored(page)).rDates[0].a === 1, '팝업 확인 저장');
      check(await page.locator('#rpu').isHidden() && !(await bannerTxt(page)), '확인 후 팝업·배너 사라짐');
      check(await page.locator('.cell[data-day="2026-11-13"] .rchip.dim').count() === 1, '확인한 칩은 흐리게');
      await ctx.close();
    }
    // 놓친 알림: 09:00 알림을 10:00에 열면 '놓친 알림' + 항목 열기
    {
      const { ctx, page } = await newPage({ width: 375, height: 812 }, store([item({ remind: [1], rTime: '09:00', due: '2026-11-16' }), item({ id: 'r2', title: '두 번째', remind: [], rDates: [{ d: '2026-11-13', t: '08:30' }] })]));
      check(await page.locator('#rpu').isVisible(), '놓친 알림 팝업 안 뜸');
      check((await page.locator('#rpu-h').textContent()) === '놓친 알림', '놓친 알림 제목');
      check(await page.locator('#rpu .rpr').count() === 2, '놓친 알림 2건');
      check(await inView(page, '#rpu'), '375 팝업이 화면 밖');
      await page.screenshot({ path: path.join(OUT, 'remind2-missed-375.png'), animations: 'disabled' });
      await page.locator('#rpu .rpr').first().locator('[data-act=popen]').last().click(); await page.waitForTimeout(60);
      check(await page.locator('#d-title').count() === 1, '항목 열기로 상세 안 열림');
      check(await page.locator('#rpu .rpr').count() === 1, '연 항목은 팝업에서 빠짐');
      await ctx.close();
    }
    // 기본 프리셋(7·3·1·당일)으로 빠른 추가한 항목 여러 개: 칩 밀도 확인용 스크린샷, 기한 칸엔 알림 칩 없음
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([]));
      for (const t of ['11/23 주간 보고', '11/24 예산 검토 #예산', '11/30 월말 마감 !높음', '11/26 감사 준비']) { await page.fill('#qa', t); await page.keyboard.press('Enter'); await page.waitForTimeout(30); }
      await page.screenshot({ path: path.join(OUT, 'remind2-default-preset-1440.png') });
      check(await page.locator('.cell[data-day="2026-11-23"] .rchip[aria-label*="주간 보고"]').count() === 0, '기한 칸에 같은 항목 알림 칩');
      check(await page.locator('.cell[data-day="2026-11-20"] .rchip').count() === 2, '11/20 칸 칩 수(주간 보고 3일 전·예산 검토 3일 전 당김) ' + (await page.locator('.cell[data-day="2026-11-20"] .rchip').count()));
      // 기한을 앞당겨 범위 밖이 된 고른 날짜도 미니 달력에서 지울 수 있다
      await page.locator('.cell[data-day="2026-11-26"] .chip').first().click();
      await page.locator('#detail [data-act=rmcal]').click();
      await page.locator('#mcal [data-day="2026-11-25"]').click(); await page.waitForTimeout(40);
      await page.keyboard.press('Escape');
      await page.fill('#d-due', '2026-11-24'); await page.waitForTimeout(250);
      check((await page.locator('#d-rdl').textContent()).includes('기한 뒤'), '기한 뒤 경고');
      await page.locator('#detail [data-act=rmcal]').click();
      await page.locator('#mcal [data-day="2026-11-25"]').click(); await page.waitForTimeout(40);
      check((await page.locator('#d-rdl').textContent()) === '', '범위 밖 고른 날짜 지우기');
      await ctx.close();
    }
    // 설정: 기본 시각 · 알림음 · 알림 칩 끄기
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ remind: [], rDates: [{ d: '2026-11-18', t: '' }] })]));
      check(await page.locator('.rchip').count() === 1, '설정 전 칩');
      await page.locator('[data-act=settings][data-tab=days]').click();
      await page.locator('#tab-remind').click();
      await page.fill('#s-rtime', '09:30'); await page.locator('#s-rtime').dispatchEvent('change'); await page.waitForTimeout(40);
      await page.locator('#s-rchip').uncheck(); await page.waitForTimeout(40);
      await page.screenshot({ path: path.join(OUT, 'remind2-settings-1440.png') });
      const st = await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).style);
      check(st.remindTime === '09:30' && st.remindChips === false && st.remindSound === true, '설정 저장 ' + JSON.stringify([st.remindTime, st.remindChips, st.remindSound]));
      check(await page.locator('.rchip').count() === 0, '칩 끄기 안 됨');
      await page.keyboard.press('Escape');
      await page.fill('#qa', '11/24 시각 기본값'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      const q = await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).items.find(i => i.title === '시각 기본값'));
      check(q && q.rTime === '09:30', '새 항목 기본 시각 ' + (q && q.rTime));
      await ctx.close();
    }
    // 백업 JSON 방어: 속성에 넣는 id 는 안전한 값으로 교체, 타입이 틀린 필드에도 앱이 멈추지 않는다
    {
      const evil = '"><img src=x onerror="window.__x=1">';
      const bad = [item({ id: evil, title: 11, tags: 'abc', assignees: 5, checklist: 'x', links: [{ id: evil, name: 'a.pdf', path: '', h: true }, 7, null], rDates: [{ d: '2026-02-30', t: '' }] }), item({ id: 'r9', due: 20261113 }), item({ id: 'r8', due: '2026-11-18' })];
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store(bad));
      await page.waitForTimeout(100);
      check(await page.evaluate(() => window.__x) === undefined, 'XSS 실행됨');
      const st = await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1') || '{"items":[]}'));
      check(await page.locator('.rchip').count() > 0, '잘못된 타입 백업에서 앱이 멈춤');
      await page.locator('.chip').first().click(); await page.waitForTimeout(60);
      const ids = await page.evaluate(() => [...document.querySelectorAll('[data-id],[data-l]')].map(e => e.dataset.id || e.dataset.l));
      check(ids.every(x => /^[\w-]+$/.test(x)), '속성 id 가 안전하지 않음 ' + ids.join('|'));
      check(await page.evaluate(() => window.__x) === undefined, 'XSS 실행됨(상세)');
      await ctx.close();
    }
    // 저장 실패 토스트 · 다른 탭 저장 반영 · 기한 지남 문구 · 접근 이름 · 팝업 위치
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ remind: [1], due: '2026-11-16' })]));
      check((await bannerTxt(page)).includes('알림'), '배너 있음(저장 전)');
      await page.evaluate(() => { const k = 'weekday-cal-v1', o = JSON.parse(localStorage.getItem(k)); o.items[0].rAck = '2026-11-15'; const v = JSON.stringify(o); window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: v, storageArea: localStorage })); });
      await page.waitForTimeout(80);
      check(!(await bannerTxt(page)), '다른 탭의 확인이 반영 안 됨');
      await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error('quota'); }; });
      await page.fill('#qa', '11/24 저장 실패'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      check((await page.locator('#toast').textContent()).includes('저장 실패'), '저장 실패 토스트');
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ remind: [7], due: '2026-11-12' })]));
      const c = page.locator('.cell[data-day="2026-11-05"] .rchip');
      check(await c.count() === 1 && /기한 지남/.test(await c.getAttribute('data-pop')) && !/확인함/.test(await c.getAttribute('data-pop')) && /기한 지남/.test(await c.getAttribute('aria-label')), '지연 미확인 칩이 확인함으로 표시 ' + (await c.getAttribute('data-pop')));
      const bef = await c.evaluate(e => [getComputedStyle(e).position, getComputedStyle(e, '::before').top]);
      check(bef[0] === 'relative' && bef[1] === '-3px', '칩 터치 영역 확장 ' + bef);
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage({ width: 375, height: 812 }, store([item({ remind: [1], rTime: '09:00', due: '2026-11-16' })]));
      check(await page.locator('#rpu [data-act=pack]').getAttribute('aria-label') === '확인: 감사 자료', '팝업 버튼 접근 이름');
      check(await page.locator('#rpu [data-act=popen]').last().getAttribute('aria-label') === '항목 열기: 감사 자료', '항목 열기 접근 이름');
      check((await page.locator('#rpu').boundingBox()).height <= 812 * 0.43, '375 팝업 높이 제한');
      check(await page.locator('#rpu .nw').count() === 1, 'D-n 줄바꿈 방지');
      await ctx.close();
    }
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ remind: [1], rTime: '09:00', due: '2026-11-16' })]));
      await page.locator('[data-act=settings][data-tab=days]').click(); await page.waitForTimeout(60);
      const r = await page.evaluate(() => [document.getElementById('rpu').getBoundingClientRect().top, document.querySelector('#modal .mh').getBoundingClientRect().bottom, document.getElementById('rpu').classList.contains('low')]);
      check(r[2] && r[0] > r[1], '팝업이 설정 모달 머리를 가림 ' + r);
      await ctx.close();
    }
    // 절전 복귀: 10:30 알림은 1시간 건너뛴 뒤에는 놓친 알림
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ remind: [], rDates: [{ d: '2026-11-13', t: '10:30' }] })]));
      check(await page.locator('#rpu').isHidden(), '10:30 전 팝업');
      await page.clock.fastForward(60 * 60000); await page.waitForTimeout(80);
      check(await page.locator('#rpu').isVisible() && (await page.locator('#rpu-h').textContent()) === '놓친 알림', '절전 복귀 알림이 새 알림으로 표시 ' + (await page.locator('#rpu-h').textContent().catch(() => '')));
      await ctx.close();
    }
    // 미니 달력: 상세 본문을 스크롤해 버튼이 가려지면 닫힌다
    {
      const { ctx, page } = await newPage({ width: 1440, height: 520 }, store([item({ checklist: Array.from({ length: 12 }, (_, i) => ({ t: 'c' + i, d: false })) })]));
      await page.locator('.chip').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=rmcal]').click(); await page.waitForTimeout(60);
      check(await page.locator('#mcal').isVisible(), '미니 달력 안 열림');
      await page.evaluate(() => { const d = document.querySelector('#detail .db'); d.scrollTop = d.scrollHeight; }); await page.waitForTimeout(80);
      check(await page.locator('#mcal').isHidden(), '버튼이 가려졌는데 미니 달력이 떠 있음');
      await ctx.close();
    }
    // 모든 ⓘ 툴팁이 뷰포트 안(8px 여백)에 있고 .modal/.db/.mb 에 잘리지 않는다 (position:fixed)
    for (const vp of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }, { width: 768, height: 1024 }, { width: 375, height: 812 }]) {
      const { ctx, page } = await newPage(vp, store([item({ remind: [3], rDates: [{ d: '2026-11-16', t: '' }] })]));
      let n = 0;
      const scan = async (label) => {
        const cnt = await page.locator('.ti').count();
        const L = page.locator('.ti');
        for (let i = 0; i < cnt; i++) {
          const ti = L.nth(i);
          if (!(await ti.isVisible()) || await ti.evaluate(e => !!e.closest('[inert]'))) continue;
          await ti.evaluate(e => e.scrollIntoView({ block: 'center' })); const bb = await ti.boundingBox(); if (!(await ti.evaluate((e, b) => { const x = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!x && e.contains(x); }, bb))) continue; await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await page.waitForTimeout(20);
          const r = await ti.evaluate(e => {
            const t = e.querySelector('.tt'), b = t.getBoundingClientRect(), a = e.getBoundingClientRect();
            let clip = false;
            for (let p = e.parentElement; p; p = p.parentElement) { if (getComputedStyle(p).transform !== 'none' || getComputedStyle(p).contain !== 'none') clip = true; }
            return { pos: getComputedStyle(t).position, op: getComputedStyle(t).opacity, l: b.left, t: b.top, r: b.right, b: b.bottom, w: innerWidth, h: innerHeight, over: b.bottom > a.top && b.top < a.bottom && b.right > a.left && b.left < a.right, clip };
          });
          n++;
          const ok = r.pos === 'fixed' && r.op === '1' && r.l >= 7.5 && r.t >= 7.5 && r.r <= r.w - 7.5 && r.b <= r.h - 7.5 && !r.over && !r.clip;
          check(ok, `ⓘ 툴팁 잘림 ${vp.width}x${vp.height} ${label} #${i} ` + JSON.stringify(r));
          await page.mouse.move(0, 0);
        }
      };
      await scan('홈');
      await page.locator('.chip').first().click(); await page.waitForTimeout(60);
      await scan('상세');
      await page.evaluate(() => document.querySelector('[data-act=settings][data-tab=days]').click()); await page.waitForTimeout(80);
      for (const tab of ['days', 'remind', 'links', 'style', 'wp', 'data']) {
        await page.evaluate(t => document.getElementById('tab-' + t).click(), tab); await page.waitForTimeout(60);
        await scan('설정:' + tab);
      }
      await page.keyboard.press('Escape'); await page.waitForTimeout(60);
      await page.evaluate(() => { const c = document.querySelector('.cell[data-day="2026-11-13"]'); c.click(); }); await page.waitForTimeout(80);
      await scan('날짜 모달');
      check(n >= 10, 'ⓘ 검사 개수 부족 ' + n);
      await ctx.close();
    }
    console.log('  remind: V12 시나리오 실행');

    // ---- V13(v14 기능): 반복 생성 → 칩 ↻ → 한 회차만 삭제 → 공휴일 끄기 재적용 → 이후 모두 수정 → 새로고침 유지 ----
    const all = p => p.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).items);
    const ser = (items, t) => items.filter(i => i.title === t && i.sid);
    const noOverflow = (p, sel) => p.evaluate(s => [...document.querySelectorAll(s)].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map(e => e.dataset.act || e.id || e.className), sel);
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([]));
      await page.fill('#qa', '주간 보고 ~매주금 #회의');
      check((await page.locator('#qa-hint').textContent()).includes('매주 금 · 33회'), '반복 힌트 ' + (await page.locator('#qa-hint').textContent()));
      await page.keyboard.press('Enter'); await page.waitForTimeout(80);
      check((await page.locator('#toast').textContent()) === '11/13(금)부터 반복 33회 추가', '반복 추가 토스트 ' + (await page.locator('#toast').textContent()));
      let it = ser(await all(page), '주간 보고');
      check(it.length === 33 && new Set(it.map(i => i.sid)).size === 1 && new Set(it.map(i => i.id)).size === 33, '매주 금 33회 ' + it.length);
      check(it.every(i => i.tags[0] === '회의' && i.rec && i.rec.f === 'w' && i.remind.join() === '0'), '회차 필드 복사(반복 기본 알림 = 당일)');
      check(it.find(i => i.occ === '2026-12-25').due === '2026-12-24' && it.find(i => i.occ === '2027-01-01').due === '2026-12-31', '성탄절·신정 앞 평일');
      // 새 회차는 이미 지난 알림을 확인 처리 → 배너는 오늘 회차의 오늘 알림만
      check(/알림 1건/.test(await bannerTxt(page)) || !(await bannerTxt(page)), '반복 생성 뒤 알림 배너 ' + (await bannerTxt(page)));
      const chip = page.locator('.cell[data-day="2026-11-20"] .chip').first();
      check(await chip.locator('svg.rp').count() === 1 && /반복/.test(await chip.getAttribute('aria-label')), '칩 ↻ 표시·aria');
      await page.screenshot({ path: path.join(OUT, 'recur-chips-1440.png') });
      // 옮겨진 회차: 상세에 원래 날짜 줄
      await page.locator('[data-act=next]').click(); await page.waitForTimeout(40);
      await page.locator('.cell[data-day="2026-12-24"] .chip').first().click(); await page.waitForTimeout(60);
      const sum = await page.locator('#d-rsum').textContent();
      check(sum.includes('원래 12/25(금) → 12/24(목)로 당김') && sum.includes('33회 중 7번째'), '상세 반복 요약 ' + sum);
      await page.screenshot({ path: path.join(OUT, 'recur-detail-1440.png') });
      // 한 회차만 삭제 (11/27)
      await page.locator('[data-act=prev]').click(); await page.waitForTimeout(40);
      await page.locator('.cell[data-day="2026-11-27"] .chip').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=armdel]').click();
      check(await page.locator('#detail [data-act=del]').textContent() === '이 회차만' && await page.locator('#detail [data-act=delall]').count() === 1, '삭제 선택 버튼');
      await page.screenshot({ path: path.join(OUT, 'recur-delete-arm-1440.png') });
      await page.locator('#detail [data-act=del]').click(); await page.waitForTimeout(60);
      it = ser(await all(page), '주간 보고');
      check(it.length === 32 && !it.some(i => i.occ === '2026-11-27') && it.every(i => i.rec.skip.includes('2026-11-27')), '이 회차만 삭제 ' + it.length);
      // 공휴일 12/25 끄기 → 다시 적용: 12/25로 돌아오고, 지운 11/27은 안 생김
      await page.locator('[data-act=settings][data-tab=days]').click();
      await page.locator('#hol-2026-12-25').uncheck(); await page.waitForTimeout(60);
      await page.keyboard.press('Escape');
      it = ser(await all(page), '주간 보고');
      check(it.find(i => i.occ === '2026-12-25').due === '2026-12-25' && !it.some(i => i.occ === '2026-11-27') && it.length === 32, '공휴일 끄기 재적용 ' + it.length);
      // 손으로 옮긴 회차는 이 회차만
      await page.locator('.cell[data-day="2026-11-20"] .chip').first().click(); await page.waitForTimeout(60);
      await page.fill('#d-due', '2026-11-19'); await page.waitForTimeout(250);
      check((await page.locator('#d-rsum').textContent()).includes('원래 11/20(금) → 11/19(목)로 옮김'), '옮긴 회차 줄 ' + (await page.locator('#d-rsum').textContent()));
      it = ser(await all(page), '주간 보고');
      check(it.find(i => i.occ === '2026-11-20').rMoved === true && it.find(i => i.occ === '2026-11-20').due === '2026-11-19', 'rMoved 저장');
      // 이후 모두 수정: 12/11 회차에서 월요일 추가 → 앞 회차는 12/10까지, 뒤는 월·금
      await page.locator('[data-act=next]').click(); await page.waitForTimeout(40);
      await page.locator('.cell[data-day="2026-12-11"] .chip').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=rday][data-v="1"]').click(); await page.waitForTimeout(40);
      check((await page.locator('#d-rsum').textContent()).startsWith('매주 월·금'), '초안 요약 ' + (await page.locator('#d-rsum').textContent()));
      check(await page.locator('#detail [data-act=rapply]').textContent() === '이후 모두 바꾸기', '이후 모두 바꾸기 버튼');
      await page.screenshot({ path: path.join(OUT, 'recur-draft-1440.png') });
      await page.locator('#detail [data-act=rapply]').click(); await page.waitForTimeout(80);
      it = ser(await all(page), '주간 보고');
      const early = it.filter(i => i.occ < '2026-12-11'), late = it.filter(i => i.occ >= '2026-12-11');
      check(new Set(early.map(i => i.sid)).size === 1 && new Set(late.map(i => i.sid)).size === 1 && early[0].sid !== late[0].sid, '이후 모두: 묶음 분리');
      check(early.every(i => i.rec.until === '2026-12-10') && late.every(i => i.rec.days.join() === '1,5'), '앞 회차 끝 = 12/10, 뒤 회차 월·금');
      check(late.some(i => i.due === '2026-12-14') && early.length === 3, '12/14(월) 회차 생김 ' + early.length);
      const nAfter = it.length;
      // 이후 모두에 적용 (제목)
      await page.locator('.cell[data-day="2026-12-14"] .chip').first().click(); await page.waitForTimeout(60);
      await page.fill('#d-title', '주간 보고 v2'); await page.waitForTimeout(250);
      await page.locator('#detail [data-act=armrcopy]').click();
      await page.locator('#detail [data-act=rcopy]').click(); await page.waitForTimeout(60);
      const v2 = (await all(page)).filter(i => i.title === '주간 보고 v2');
      check(v2.length === late.filter(i => i.occ >= '2026-12-14').length, '이후 모두에 적용 ' + v2.length);
      // 새로고침 유지
      await page.reload(); await page.waitForTimeout(150);
      const after = (await all(page)).filter(i => i.sid);
      check(after.length === nAfter, '새로고침 뒤 회차 수 ' + after.length + '/' + nAfter);
      check(await page.locator('#grid .chip svg.rp').count() > 0, '새로고침 뒤 ↻');
      // 이후 모두 삭제 (1/4 회차부터)
      await page.locator('[data-act=next]').click(); await page.waitForTimeout(40);
      await page.locator('[data-act=next]').click(); await page.waitForTimeout(40);
      await page.locator('.cell[data-day="2027-01-04"] .chip').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=armdel]').click();
      await page.locator('#detail [data-act=delall]').click(); await page.waitForTimeout(60);
      const rest = (await all(page)).filter(i => i.sid);
      check(rest.every(i => i.due < '2027-01-04') && rest.length > 0, '이후 모두 삭제 ' + rest.length);
      check(/이후 \d+회 삭제/.test(await page.locator('#toast').textContent()), '이후 모두 삭제 토스트');
      // 복제는 단일 항목
      await page.locator('[data-act=prev]').click(); await page.waitForTimeout(40);
      await page.locator('.cell[data-day="2026-12-14"] .chip').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=dup]').click(); await page.waitForTimeout(60);
      const dupd = (await all(page)).find(i => i.title.endsWith('(복사)'));
      check(dupd && !dupd.sid && !dupd.occ && !dupd.rec, '복제는 단일 항목');
      // 다른 탭의 저장(storage 이벤트)으로 회차가 다시 만들어지지 않는다
      const before = (await all(page)).length;
      await page.evaluate(() => { const k = 'weekday-cal-v1'; window.dispatchEvent(new StorageEvent('storage', { key: k, newValue: localStorage.getItem(k), storageArea: localStorage })); });
      await page.waitForTimeout(80);
      check((await all(page)).length === before && (await page.evaluate(() => document.querySelectorAll('#grid .chip').length)) > 0, '다른 탭 저장 반영 후 회차 수 그대로');
      await ctx.close();
    }
    // 상세 패널에서 반복 만들기 → 매월 둘째 금 → 끝 횟수 · 375/1440 잘림
    for (const vp of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      const tag = vp.width;
      const { ctx, page } = await newPage(vp, store([item({ due: '2026-11-13', remind: [] })]));
      await page.locator('.cell[data-day="2026-11-13"] .chip').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=rkind][data-v=m]').click(); await page.waitForTimeout(40);
      check(await page.locator('#detail [data-act=rmon]').count() === 3, `[${tag}] 매월 방식 3개(13일·둘째 금·말일) ` + (await page.locator('#detail [data-act=rmon]').allTextContents()).join('|'));
      await page.locator('#detail [data-act=rmon][data-v=nth]').click(); await page.waitForTimeout(40);
      await page.locator('#detail [data-act=rend][data-v=count]').click(); await page.waitForTimeout(40);
      await page.fill('#d-rcnt', '5'); await page.waitForTimeout(40);
      check((await page.locator('#d-rsum').textContent()) === '매월 둘째 금 · 5회', `[${tag}] 초안 요약 ` + (await page.locator('#d-rsum').textContent()));
      const ov = await noOverflow(page, '#detail button, #detail input');
      check(ov.length === 0, `[${tag}] 반복 섹션 잘림 ` + ov.join(','));
      await page.locator('#d-rsum').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(OUT, `recur-make-${tag}.png`) });
      await page.locator('#detail [data-act=rapply]').click(); await page.waitForTimeout(80);
      const s = ser(await all(page), '감사 자료');
      check(s.map(i => i.due).join() === '2026-11-13,2026-12-11,2027-01-08,2027-02-12,2027-03-12', `[${tag}] 둘째 금 5회 ` + s.map(i => i.due).join());
      check((await page.locator('#d-title').inputValue()) === '감사 자료', `[${tag}] 적용 뒤 상세 유지`);
      await page.locator('#detail [data-act=armdel]').click(); await page.waitForTimeout(40);
      const ov2 = await noOverflow(page, '#detail .dfoot button');
      check(ov2.length === 0, `[${tag}] 삭제 버튼 잘림 ` + ov2.join(','));
      const tops2 = await page.evaluate(() => [...document.querySelectorAll('#detail .dfoot .btn')].map(b => Math.round(b.getBoundingClientRect().top)));
      check(tops2.length === 3 && new Set(tops2).size === 1, `[${tag}] 삭제 확인 버튼 한 줄 ` + tops2.join(','));
      await page.screenshot({ path: path.join(OUT, `recur-delete-${tag}.png`) });
      await ctx.close();
    }
    // 예시 데이터(창립기념일 11/27 칠하기) 그대로: 11/27 회차는 11/26 → 예시 지우기 → 11/27로 돌아옴. 375 칸에서 ↻ 와 제목
    {
      const { ctx, page } = await newPage({ width: 375, height: 812 });
      await page.fill('#qa', '주간 보고 ~매주금'); await page.keyboard.press('Enter'); await page.waitForTimeout(80);
      check(ser(await all(page), '주간 보고').find(i => i.occ === '2026-11-27').due === '2026-11-26', '예시 지정일 11/27 → 11/26');
      const w = await page.evaluate(() => [...document.querySelectorAll('#grid .chip')].filter(c => c.querySelector('.rp')).map(c => c.querySelector('.t').clientWidth));
      check(w.length > 0 && w.every(x => x > 0), '375 칸에서 반복 칩 제목 폭 0 ' + w.join(','));
      await page.screenshot({ path: path.join(OUT, 'recur-grid-375.png') });
      await page.locator('#banner [data-act=clearex]').click(); await page.waitForTimeout(60);
      check(ser(await all(page), '주간 보고').find(i => i.occ === '2026-11-27').due === '2026-11-27', '예시 지우기 뒤 11/27로 복귀');
      await ctx.close();
    }
    // 평일 매일: 회차 수·저장 크기·그리기 시간, 지정일 추가 시 재적용
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([]));
      await page.fill('#qa', '일일 점검 ~매일'); await page.keyboard.press('Enter'); await page.waitForTimeout(80);
      const d = ser(await all(page), '일일 점검');
      check(d.length === 156 && !d.some(i => i.due === '2026-12-25'), '평일 매일 156회 ' + d.length);
      const perf = await page.evaluate(() => { const t = performance.now(); for (let i = 0; i < 5; i++) document.querySelector('[data-act=next]').click(); for (let i = 0; i < 5; i++) document.querySelector('[data-act=prev]').click(); return { ms: (performance.now() - t) / 10, kb: localStorage.getItem('weekday-cal-v1').length / 1024 }; });
      console.log(`  recur: 평일 매일 156회 · 한 달 그리기 ${perf.ms.toFixed(1)}ms · 저장 ${perf.kb.toFixed(0)}KB`);
      check(perf.ms < 200 && perf.kb < 1500, '성능 ' + JSON.stringify(perf));
      await page.locator('[data-act=settings][data-tab=days]').click();
      await page.fill('#c-date', '2026-11-18'); await page.fill('#c-name', '휴가'); await page.locator('[data-act=cadd]').click(); await page.waitForTimeout(60);
      check(!ser(await all(page), '일일 점검').some(i => i.due === '2026-11-18'), '지정 휴무일 추가 → 그날 회차 삭제');
      await page.locator('#co-' + (await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).customs[0].id))).uncheck(); await page.waitForTimeout(60);
      check(ser(await all(page), '일일 점검').some(i => i.due === '2026-11-18'), '칠하기 끄면 회차 다시 생김');
      await ctx.close();
    }
    // 백업 방어: 잘못된 sid/rec, 같은 sid+occ 중복(구버전 복제), XSS sid
    {
      const evil = '"><img src=x onerror="window.__y=1">';
      const rec = { f: 'w', days: [5], from: '2026-11-13', until: '', count: 0, skip: [] };
      const bad = [item({ id: 'k1', due: '2026-11-13', sid: 'g1', occ: '2026-11-13', rec }), item({ id: 'k2', due: '2026-11-13', sid: 'g1', occ: '2026-11-13', rec }), item({ id: 'k3', due: '2026-11-16', sid: evil, occ: '2026-11-16', rec }), item({ id: 'k4', due: '2026-11-17', sid: 'g2', occ: '2026-11-17', rec: { f: 'zz' } }), item({ id: 'k5', due: '2026-11-18', sid: 'g3', occ: '2026-02-30', rec })];
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store(bad));
      await page.locator('.chip').first().click(); await page.waitForTimeout(60);
      check(await page.evaluate(() => window.__y) === undefined, 'XSS sid 실행됨');
      const st = await page.evaluate(() => { const S = JSON.parse(localStorage.getItem('weekday-cal-v1') || 'null'); return S && S.items.map(i => [i.id, i.sid, i.occ, !!i.rec]); });
      // 첫 렌더에선 저장 전일 수 있어 직접 저장을 유도
      await page.fill('#d-title', '감사 자료'); await page.waitForTimeout(250);
      const st2 = await page.evaluate(() => JSON.parse(localStorage.getItem('weekday-cal-v1')).items.map(i => [i.id, i.sid, i.occ, !!i.rec]));
      check(JSON.stringify(st2) === JSON.stringify([['k1', 'g1', '2026-11-13', true], ['k2', '', '', false], ['k3', '', '', false], ['k4', '', '', false], ['k5', '', '', false]]), '반복 필드 정규화 ' + JSON.stringify(st2 || st));
      await ctx.close();
    }
    console.log('  recur: V13 시나리오 실행');
    // ---- v15 회귀: PR #4 적대적 리뷰 결함 ----
    const act = p => p.evaluate(() => { const a = document.activeElement; return a && a.dataset ? (a.dataset.act || a.id || a.tagName) : null; });
    {
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([]));
      // 10) 틀린 반복 토큰은 오류, 제목에 안 들어감
      for (const t of ['주간보고 ~매주토', '주간보고 ~매주일', 'x ~매월다섯째금', 'x ~ 매주금', 'x ~매주금 ~매주월']) {
        await page.fill('#qa', t);
        check((await page.locator('#qa-hint').textContent()) === '반복 형식 확인 (예: ~매주금)', '틀린 반복 힌트 ' + t);
        await page.keyboard.press('Enter'); await page.waitForTimeout(40);
      }
      check((await all(page)).length === 0, '틀린 반복 토큰으로 항목 생김 ' + (await all(page)).map(i => i.title).join('|'));
      // 3) 반복 3개(매일)를 만들어도 기본 알림은 당일만 → 배너 1건 이하, 내일 칸에 알림 칩 없음
      for (const t of ['예산 보고 ~매일', '시스템 점검 ~매일', '회의 자료 ~매일']) { await page.fill('#qa', t); await page.keyboard.press('Enter'); await page.waitForTimeout(60); }
      const its = (await all(page)).filter(i => i.sid);
      check(its.length === 156 * 3 && its.every(i => i.remind.join() === '0'), '매일 반복 기본 알림 = 당일 ' + its.length);
      check(await page.locator('.cell[data-day="2026-11-16"] .rchip').count() === 0 && await page.locator('.cell[data-day="2026-11-09"] .rchip').count() === 0, '반복 알림 칩이 칸을 덮음');
      // 14) 토스트는 클릭을 막지 않음
      check(await page.evaluate(() => getComputedStyle(document.getElementById('toast')).pointerEvents) === 'none', '토스트 pointer-events');
      // 2) 진행 중 회차는 지정 휴무일 추가로 안 지워지고, 지정일을 지우면 원래대로
      await page.locator('.cell[data-day="2026-11-18"] .chip').first().click(); await page.waitForTimeout(60);
      const doingId = await page.locator('.cell[data-day="2026-11-18"] .chip').first().getAttribute('data-id');
      await page.locator('#detail [data-act=status][data-v=doing], #detail [data-f=status][data-v=doing]').first().click().catch(() => {});
      await page.fill('#d-memo', '진행 메모'); await page.waitForTimeout(250);
      await page.keyboard.press('Escape'); await page.waitForTimeout(40);
      await page.locator('[data-act=settings][data-tab=days]').click();
      await page.fill('#c-date', '2026-11-18'); await page.fill('#c-name', '휴가'); await page.locator('[data-act=cadd]').click(); await page.waitForTimeout(60);
      let st = await all(page);
      check(st.some(i => i.id === doingId && i.memo === '진행 메모') && st.filter(i => i.sid && i.due === '2026-11-18').length === 1, '지정 휴무일 추가: 메모 있는 회차는 남고 빈 회차만 지움');
      await page.locator('[data-act=cdel]').first().click(); await page.waitForTimeout(60);
      st = await all(page);
      check(st.filter(i => i.sid && i.due === '2026-11-18').length === 3 && st.some(i => i.id === doingId), '지정일 지우면 원래대로 3개 ' + st.filter(i => i.sid && i.due === '2026-11-18').length);
      await ctx.close();
    }
    {
      // 1) 이후 모두 바꾸기: 완료한 지난 회차(anchor)를 지우거나 옮기지 않음
      const rec = { f: 'w', days: [1, 3], from: '2026-11-02', until: '', count: 0, skip: [] };
      const g = ['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-11', '2026-11-16', '2026-11-18', '2026-11-23', '2026-11-25'].map((d, j) => item({ id: 'w' + j, title: '회의록', due: d, sid: 'gw', occ: d, rec, remind: [] }));
      g[2].status = 'done'; g[2].memo = '11/9 결론';
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store(g));
      await page.locator('[data-act=item][data-id=w2]').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=rday][data-v="1"]').click(); await page.waitForTimeout(40);
      await page.locator('#detail [data-act=rapply]').click(); await page.waitForTimeout(80);
      const k = (await all(page)).find(i => i.id === 'w2');
      check(k && k.due === '2026-11-09' && k.status === 'done' && k.memo === '11/9 결론', '완료한 anchor 유지 ' + JSON.stringify(k && [k.due, k.status, k.sid]));
      // 12·13) arm 포커스 · Esc는 arm/초안만 풀기 · 16) aria-label · 15) 삭제 버튼 한 줄
      await page.locator('[data-act=item][data-id=w7]').first().click(); await page.waitForTimeout(60);
      await page.locator('#detail [data-act=armdel]').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(40);
      check(await act(page) === 'disarm', 'armdel 뒤 포커스 ' + await act(page));
      const tops = await page.evaluate(() => [...document.querySelectorAll('#detail .dfoot .btn')].map(b => [b.dataset.act, Math.round(b.getBoundingClientRect().top), b.getAttribute('aria-label')]));
      check(new Set(tops.map(x => x[1])).size === 1 && tops.length === 3, '삭제 arm 버튼 한 줄 ' + JSON.stringify(tops));
      check(tops.find(x => x[0] === 'del')[2] === '이 회차만 삭제' && tops.find(x => x[0] === 'delall')[2] === '이후 모두 삭제', '삭제 arm aria-label');
      await page.keyboard.press('Escape'); await page.waitForTimeout(40);
      check(await page.locator('#detail .db').count() === 1 && await act(page) === 'armdel', 'Esc: 삭제 arm만 풀고 트리거로 ' + await act(page));
      await page.locator('#detail [data-act=disarm]').count();
      await page.locator('#detail [data-act=armrcopy]').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(40);
      check(await act(page) === 'disarm', 'armrcopy 뒤 포커스');
      await page.keyboard.press('Enter'); await page.waitForTimeout(40);
      check(await act(page) === 'armrcopy', '취소 뒤 트리거로 ' + await act(page));
      await page.keyboard.press('Enter'); await page.waitForTimeout(40); await page.keyboard.press('Tab'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
      check(await act(page) === 'armrcopy', 'rcopy 뒤 트리거로 ' + await act(page));
      await page.locator('#detail [data-act=rday][data-v="2"]').click(); await page.waitForTimeout(40);
      await page.locator('#detail [data-act=rcancel]').focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(40);
      check(await act(page) === 'rkind', 'rcancel 뒤 포커스 ' + await act(page));
      await page.locator('#detail [data-act=rday][data-v="2"]').click(); await page.waitForTimeout(40);
      await page.keyboard.press('Escape'); await page.waitForTimeout(40);
      check(await page.locator('#detail .db').count() === 1 && await page.locator('#detail [data-act=rapply]').count() === 0, 'Esc: 반복 초안만 풀기');
      check(await page.locator('#detail .ti[aria-label="반복 도움말"]').count() === 1, 'ⓘ 반복 도움말 이름');
      await ctx.close();
    }
    {
      // 9) 저장된 반복(횟수 10)의 횟수 칸에 바로 입력: 첫 글자에 다시 그려지지 않아 캐럿 유지(20 → 20). 400 초과는 .err·적용 막음
      const rc = { f: 'w', days: [5], from: '2026-11-13', until: '', count: 10, skip: [] }, ru = Object.assign({}, rc, { count: 0, until: '2027-01-29' });
      const g = ['2026-11-13', '2026-11-20', '2026-11-27'].map((d, j) => item({ id: 'c' + j, title: '횟수', due: d, sid: 'gc', occ: d, rec: rc, remind: [] }))
        .concat(['2026-11-16'].map(d => item({ id: 'u0', title: '끝날', due: d, sid: 'gu', occ: d, rec: Object.assign({}, ru, { days: [1], from: d }), remind: [] })));
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store(g));
      await page.locator('[data-act=item][data-id=c1]').first().click(); await page.waitForTimeout(60);
      await page.locator('#d-rcnt').selectText(); await page.keyboard.press('Backspace');
      await page.locator('#d-rcnt').pressSequentially('20'); await page.waitForTimeout(40);
      check(await page.inputValue('#d-rcnt') === '20' && (await page.locator('#d-rsum').textContent()).includes('20회'), '횟수 칸 첫 입력 20 → ' + await page.inputValue('#d-rcnt'));
      check((await page.locator('#detail [data-act=rapply]').textContent().catch(() => '')) === '이후 모두 바꾸기', '횟수 입력 뒤 적용 버튼');
      await page.locator('#d-rcnt').fill('401'); await page.waitForTimeout(40);
      check(await page.locator('#d-rsum .err').count() === 1 && await page.locator('#detail [data-act=rapply]').count() === 0, '횟수 401: 오류·적용 막음');
      // 저장된 끝 날짜를 비우면 무기한으로 적용되지 않음
      await page.locator('[data-act=item][data-id=u0]').first().click(); await page.waitForTimeout(60);
      await page.fill('#d-runtil', ''); await page.waitForTimeout(40);
      check(await page.locator('#d-rsum .err').count() === 1 && await page.locator('#detail [data-act=rapply]').count() === 0, '빈 끝 날짜: 오류·적용 막음');
      await ctx.close();
    }
    {
      // 11) ⓘ가 스크롤로 상세 본문 밖에 나갔다 돌아오면 다시 뜸
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store([item({ id: 't0', due: '2026-11-20', sid: 'gt', occ: '2026-11-20', rec: { f: 'w', days: [5], from: '2026-11-20', until: '', count: 0, skip: [] } })]));
      await page.locator('[data-act=item][data-id=t0]').first().click(); await page.waitForTimeout(60);
      const tiSel = '#detail .ti[aria-label="반복 도움말"]';
      await page.locator(tiSel).focus(); await page.waitForTimeout(30);
      await page.evaluate(() => { const db = document.querySelector('#detail .db'); db.scrollTop = 5000; }); await page.waitForTimeout(40);
      await page.evaluate(() => { const db = document.querySelector('#detail .db'); db.scrollTop = 0; }); await page.waitForTimeout(40);
      await page.mouse.move(5, 5); await page.locator(tiSel).scrollIntoViewIfNeeded(); await page.locator(tiSel).hover(); await page.waitForTimeout(40);
      check(await page.evaluate(s => !document.querySelector(s).classList.contains('tt-off') && getComputedStyle(document.querySelector(s + ' .tt')).opacity === '1', tiSel), '스크롤 뒤 툴팁 안 뜸');
      await ctx.close();
    }
    {
      // 7) 구버전에서 기한만 바꾼 회차는 rMoved로 보고 되돌리지 않음 · 8) '__proto__' sid · 2020 시작일
      const rec = { f: 'w', days: [5], from: '2026-11-06', until: '', count: 0, skip: [] }, old = Object.assign({}, rec, { from: '2020-01-03' });
      const its = [item({ id: 'o1', due: '2026-12-15', sid: 'go', occ: '2026-12-11', rec }), item({ id: 'o2', due: '2026-12-18', sid: 'go', occ: '2026-12-18', rec }),
        item({ id: 'p1', due: '2026-12-25', sid: '__proto__', occ: '2026-12-25', rec }), item({ id: 'z1', due: '2026-12-04', sid: 'gz', occ: '2026-12-04', rec: old }), item({ id: 'z2', due: '2026-12-11', sid: 'gz', occ: '2026-12-11', rec: old })];
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store(its));
      await page.locator('[data-act=settings][data-tab=days]').click();
      await page.locator('#hol-2026-12-25').uncheck(); await page.waitForTimeout(60);
      const st = await all(page), by = id => st.find(i => i.id === id);
      check(by('o1') && by('o1').due === '2026-12-15' && by('o1').rMoved === true, '구버전에서 옮긴 회차 유지 ' + JSON.stringify(by('o1')));
      check(st.filter(i => i.sid === '__proto__').length > 1, "'__proto__' 묶음도 재적용");
      check(by('z1') && by('z2') && st.filter(i => i.sid === 'gz').length > 2, '2020 시작일 묶음 회차 유지');
      await ctx.close();
    }
    {
      // 16) .more 높이 24px
      const many = Array.from({ length: 8 }, (_, j) => item({ id: 'm' + j, title: '항목' + j, due: '2026-11-17', remind: [] }));
      const { ctx, page } = await newPage({ width: 1440, height: 900 }, store(many));
      const h = await page.evaluate(() => { const m = document.querySelector('.cell[data-day="2026-11-17"] .more'); return m && m.getBoundingClientRect().height; });
      check(h >= 24, '.more 높이 ' + h);
      await ctx.close();
    }
    console.log('  recur: v15 회귀 실행');
  }
  execFileSync(process.execPath, [path.join(__dirname, 'remind-test.js')], { stdio: 'inherit' });

  await browser.close();
  if (errors.length) { console.error('✗ ' + errors.length + ' error(s)\n' + errors.join('\n')); process.exit(1); }
  console.log('✓ 콘솔 에러 0, 키보드 흐름 OK, 구버전 데이터 OK');
})().catch(e => { console.error(e); console.error(errors.join('\n')); process.exit(1); });
