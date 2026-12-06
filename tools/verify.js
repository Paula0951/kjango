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

(async () => {
  const browser = await chromium.launch();
  const errors = [];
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
    console.log('  remind: V12 시나리오 실행');
  }
  execFileSync(process.execPath, [path.join(__dirname, 'remind-test.js')], { stdio: 'inherit' });

  await browser.close();
  if (errors.length) { console.error('✗ ' + errors.length + ' error(s)\n' + errors.join('\n')); process.exit(1); }
  console.log('✓ 콘솔 에러 0, 키보드 흐름 OK, 구버전 데이터 OK');
})().catch(e => { console.error(e); process.exit(1); });
