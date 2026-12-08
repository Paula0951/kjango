# MY CALENDAR — Design System

> 따뜻한 암실 위의 평일(월–금) 달력. 크림색 글자가 유일한 장식이고, 구조는 점선 "스티치"가 만든다.
> Base: ORYZO AI style reference (warm-dark editorial) → adapted for a dense, daily-use tool.

**Theme:** dark only (`color-scheme: dark`) · **Target:** Windows 11 / Chrome, offline intranet · **Deliverable:** one self-contained HTML (+ wallpaper PNG)

---

## 1. Principles

1. **Hierarchy before decoration.** Every filled/outlined/dimmed treatment means exactly one thing (see §3). Never reuse a treatment for a second meaning.
2. **Structure is drawn with stitches.** Dashed lines, two weights (§4). No shadows, no solid dividers.
3. **Say less in the UI.** Placeholders are short; explanations live behind an info icon (§7).
4. **Warm, never pure.** Text is cream `#ffedd7`, canvas is walnut `#100904`. No `#fff` / `#000`.
5. **Ember is rare.** Orange is only for holidays and errors.

## 2. Color tokens

| Token | Value | Use |
|---|---|---|
| `--bg` | `#100904` | Canvas (warm near-black) |
| `--fg` | `#ffedd7` | Primary text, active borders |
| `--surface` | `#382416` | Bark: selected-state fill, tooltips (the only elevated solid) |
| `--ember` | `#dc5000` | Ember (decorative borders). Never buttons |
| `--hol-fg` / `--over` | `#f0661a` | Holiday & overdue **text** (6.2:1 on bg; `#dc5000` failed AA on the holiday cell) |
| `--muted` | fg 66% on bg | Secondary text, done items, out-of-month chips |
| `--faint` | fg 52% on bg (5.1:1) | Tertiary: hints, idle icon borders. **Not for item text** |
| `--hover` | `#241710` | Cell hover fill (never equals today tint) |
| `--line` | fg 26% on bg | **Hairline** dashed separators |
| `--strong` | fg 58% on bg | **Stitch** dashed separators, strike-through, out-of-month day numbers |
| `--hol-bg` | `#2c1304` | Holiday cell fill |
| `--today-bg` | `#2a1a0c` | Today cell tint (background only, no fill on the number) |
| `--focus-tint` | `--surface` 35% on bg (`#1e120a`) | Focused input background (fg 16:1, placeholder 7.1:1) |
| `--out` | `--surface` 30% on bg | Row hover in lists (NEXT UP, day modal) |
| `--chip-h` | `--surface` 78% + fg | Primary button hover |

Removed in v10 (were unused): `--chip`, `--accent`, `--accent-soft`, `--ok`, `--win`, `--warn` (use `--ember`). The modal scrim is `--bg` at 84%, never pure black.

### Category colors (the only chroma besides holidays)

Each dimension uses its own channel: **priority = fill/weight**, **status = glyph** (○ 할 일 · ◐ 진행 중 · ✓ 완료+strike), **category = colored dot** (9px; 11px ring on urgent pills). Max **4 hues + neutral**; contrast on `#100904` ≥ 8:1, distinct under deuteranopia/protanopia/tritanopia.

| Token | Hex | Name |
|---|---|---|
| `--c1` | `#a3c47a` | 세이지 |
| `--c2` | `#e6c95c` | 머스터드 |
| `--c3` | `#c3a0e8` | 라일락 |
| `--c4` | `#e08fb6` | 로즈 |
| `--c0` | `#cdb79a` | 샌드 (no tag) |

A tag's color is auto-picked from its name, and can be changed by clicking its dot in the filter drawer (stored in `S.tagColors`). Color is never the only cue: tag text, status glyph and priority pill carry the same information. The wallpaper draws the same hexes.

Custom date colors and user presets (월넛·그래파이트·포레스트·미드나이트) override these via `STYLE_VARS`.

## 3. Visibility hierarchy (item & date states)

Rule: **solid cream fill is reserved for "urgent" only.** Everything else uses outline, text weight or dimming.

| Level | State | Treatment |
|---|---|---|
| 1 | **Urgent** (중요도 높음, not done) | Cream-filled pill, bg-colored text, `!` prefix. Always shown in the cell |
| 2 | **Active** | Cream text, tag dot |
| 3 | **Done** | `--muted` text + 1.5px `--strong` strike-through + `✓` prefix (the ✓ is not struck) |
| 4 | **Out-of-month** | Day number `--strong`; chips/“+N개 더” `--muted` |

Date markers (never a cream fill, so they can't be confused with urgent pills):

- **Today** — 2px dashed cream frame around the whole cell + 2px ring on the (bold) day number + 11px `TODAY` + `#2a1a0c` tint + the weekday header (e.g. FRI 금) underlined. Earlier days of the month are dimmed (`past`: number `--strong`, chips 78%) so today is the brightest place on the screen.
- **Holiday** — ember day number + ember label + `--hol-bg` cell.
- **Custom day** — user color label (optional full-cell tint). New days default to `--c3`.
- **Overdue** (not done, due < today) — `D+n` label in `--over` beside the chip, never dimmed by `past`; `지연 D+n` badge in the day modal; hero stat `지연 N` (all months, number in `--over`). Text always accompanies the color.
- **Reminder due today** — 12px bell glyph (`#i-bell`) + `D-n` in `--fg` beside the chip (`.rmd`; below 640px the bell only); chip `aria-label` gets `, 알림 D-n`. No fill, no new colour.
- **Reminder chip** (`.rchip`, v12) — on the cell of the day the reminder fires: 1px **dashed** `--faint` pill, 12px, bell + short title + `HH:MM` when timed (time hidden below 640px). Dashed outline = "not an item"; it never takes the cream fill. One chip per item per cell: reminders pulled onto the same day merge (the popover lists each offset), and no chip goes on the item's own due cell (the item chip and its `.rmd` bell are already there). A chip whose reminders are all confirmed, or whose item is overdue, is `.dim` (`--muted` text, `--line` border), not hidden. Reminder chips only use the slots left after item chips (`칸마다 미리보기`), and the rest join `+N개 더`; the day modal lists them under `알림 N`. Weekend reminders have no cell, so they get no chip (banner/popup only).

- **Recurring occurrence** (v14) — 12px repeat glyph (`#i-rep`, stroke 2.2) after the tag dot, `--muted`; inside the cream urgent pill it inherits the pill text colour (contrast). Hidden below 640px (cells keep the 1–2 title characters); the chip `aria-label` still gets `, 반복`; the day-modal row shows the same glyph (`role=img`, `반복`). No fill, no new colour; a shifted occurrence looks like any other chip on its real day.

Selected controls (filter row `.sbtn.on`, segmented buttons `.seg .on`) use **Bark fill + 1px cream border** (+ `✓` on segments) — a selected control must not look like an urgent item.

Minimum legibility: any item text ≥ `--muted` (≈ 66%). `--faint` is only for non-essential hints.

### Interaction states

- **Hover (day cell)**: `--hover` fill, 1px dashed `--strong` inner outline, contents lift 2px, `+` fades in. No scaling (it would break the shared dashed lines). Motion only under `prefers-reduced-motion: no-preference`.
- **Focus**: 2px dashed cream outline (inset on cells so it coexists with the today frame).
- **Input focus**: `2px dashed --fg` underline + `--focus-tint` (textarea: 2px dashed frame; quick-add box via `:focus-within`).
- **Keyboard**: cells are a roving-tabindex grid — arrows move day/week, Enter opens the day, PageUp/PageDown or Alt+←/→ change month (bare arrows never change month), Esc closes. Modals make the page `inert`, trap Tab, and restore focus on close; settings opens on its selected tab.
- **Focus restore**: re-renders restore focus by `id`/`data-*`. Opening an item focuses its title; closing the panel returns to the opener (chip / NEXT UP row), else the item's chip, else its day cell.
- **A11y**: `aria-current="date"` on today, descriptive `aria-label` per cell and chip (title, 중요, status, 기한 지남), `aria-pressed` on toggles, toast is `aria-live`. ⓘ is `aria-describedby` → `<span role="tooltip">`; Esc on a focused/hovered ⓘ hides only the tooltip. Settings tabs are `tablist/tab/tabpanel` with ←/→/Home/End. Hit areas ≥ 24px (`::before{inset:-5px}` on 22px icons; checklist checkbox 18px by the spacing exception).

## 4. Separators — two weights ("stitches")

| Tier | Style | Where |
|---|---|---|
| **Hairline** | `1px dashed var(--line)` | Between calendar cells, list rows (`.nrow`, `.drow`, `.lk`, `.srow`, `.trow`), inner lines |
| **Stitch** | `2px dashed var(--strong)` | Left rail edge, calendar grid outer frame, NEXT UP top, quick-add top, drawer edges & header/footer (`.dh`, `.dfoot`), modal border + header (`.mh`) + tabs, section headings (`.sec`), mobile rail bottom |
| None | — | Everything else. Depth comes from spacing, not lines |

Never thicker than 2px; never solid; never a shadow. The wallpaper mirrors this: hairline grid + a 2px (scaled) dashed outer frame.

## 5. Typography

- Stack: `Pretendard, Malgun Gothic, 맑은 고딕, Apple SD Gothic Neo, Noto Sans KR, system-ui` (no web fonts — offline).
- Weight 500 everywhere. Latin micro-labels (`MON`, `NEXT UP`, `TODAY`) uppercase with 0.14–0.18em tracking, 10–11px.
- Korean content stays sentence-case (uppercase doesn't exist; don't fake it).
- Month title: uppercase English, ~92px (wallpaper) / hero (app). Day numbers 20px tabular. Body 14px (`--fs`, user-adjustable).
- Left-aligned text throughout.

## 6. Components

- **Rail** (176px, slim): brand, month list (2 rows of year groups), 4 text tools at the bottom. No icons+labels clutter; right edge = stitch.
- **Hero**: big month, today line (`오늘 · 11월 13일 (금) · 3건 (중요 1)`, a dashed-underline button that jumps to and focuses the today cell), stats (항목/중요/완료/지연), ghost pill nav (prev/오늘/next), underline search (`검색`). At `max-height:780px` it compacts (no eyebrow, smaller title, controls in one row) along with the banner and quick-add.
- **Grid**: 5 columns, outer stitch frame, hairline inner lines. Rows `minmax(96px,auto)`; the grid's min-height fills the viewport above quick-add, and the today cell is scrolled to center on load. Cell = day number row (`.ch`) + notes + chips + "+N개 더".
- **Buttons**: ghost pill (1px cream border, 22px radius) default; filled Bark only for selected state. Radii: 12 cards/modals, 999 pills, 0 inputs.
- **Inputs**: underline only (1px cream). Focus → dashed underline.
- **Drawers**: filter (left of content, next to rail) and item detail (right, Slack-like). Stitch edges (`2px dashed --strong`). At ≥1280px the detail panel is a third grid column (`clamp(340px,24vw,440px)`) so the calendar reflows instead of being covered; below that it overlays.
- **Modals**: day / all-months / reminders / settings (tabs: 지정일 · 알림 · 문서 연결 · 스타일 · 배경화면 · 백업 · 데이터). 2px dashed border.
- **Reminders** (stage 1 of `REMINDER_PLAN.md`; all inside the HTML, no OS or browser notifications):
  - Banner (first in `#banner`, bell glyph): `알림 N건 · 지연 M  보기`. Tab title `(N) 평일 업무 달력`, back to plain at 0.
  - Reminder modal row `.arow` (a div, not a button): `D-3` · title button (opens the item) · `11월 16일 (월) · #분류` · `.btn.sm` `확인` `내일 다시` `완료`. Wraps at 375px. Focus starts on the first `확인`, moves to the same button on the next row after an action, else to close. Empty: `알림 없음`.
  - Detail panel `알림 ⓘ` under the due date: multi-toggle `.seg` (`7일 전` `3일 전` `1일 전` `당일` + preset/custom values, `aria-pressed`) + number field (`일 전`, Enter, 0–60). Below, one `--muted` 12px line per offset: `7일 전 · 11/13(금)`, or when smart alerts moved it `1일 전 · 11/13(금)로 당김` (original date in `title`).
  - Detail panel (v12): `+ 날짜` (dashed `.seg` pill, `aria-expanded`) opens the **mini calendar** `.mcal` — body-level `position:fixed` under the button (above it when there is no room, clamped to the viewport), Mon–Fri grid, `월 화 수 목 금` header, ‹ › and ×, footer `시각 [--:--] 비우면 종일`. Day buttons are toggles (`aria-pressed`, selected = Bark fill + cream border); days off in `--hol-fg`; today dashed ring; the due date dashed underline; days before today or after the due date `aria-disabled` in `--line`. Arrows move by weekday (↑↓ = week, crossing months), Enter/Space toggles, Esc closes and returns focus to `+ 날짜`; clicking or tabbing outside closes it. Picked dates list under the preset lines as `.rdr`: bell · `11/18(수) 09:00 · 2일 전` · × (delete), with an ember `· 쉬는 날` / `· 기한 뒤` warning. Below: `시각 [time] 종일` — the item time for the `N일 전` reminders (empty = all day).
  - **Chip popover** `.pop` (v12): body-level `position:fixed` Bark box like the ⓘ tooltip, shown on hover (only when `(hover:hover)`) or keyboard focus of a `.rchip`: **title** / `2일 전 · 09:00 · 직접 고름` / `기한 11월 20일 (금) · D-7` (one line per merged offset, + `(11/15(일)에서 당김)`; last line `확인함` only when confirmed, `기한 지남` when overdue and unconfirmed). `aria-hidden` — the chip's `aria-label` carries the same text. Click/Enter opens the item; on touch, tap = open. Esc hides it.
  - **Timed alert popup** `.rpu` (v12): body-level, fixed top-centre (bottom-centre `.low` while a modal is open, so the modal head and tabs stay usable), `min(560px, 100vw-24px)`, `max-height` 70vh (42vh at ≤640px, scrolls), `--bg` with a **2px dashed `--fg`** border (the only cream-bordered surface, so it reads as "now"), z-index above modals. `role=alertdialog`. Header: bell · `알림` or `놓친 알림` · `N건` · ×. Row: title button (opens item) / `7일 전 · 10:01 · 직접 고름 · 기한 11월 20일 (금) · D-7` (+ `놓침` badge when mixed; `D-n` never wraps) / `.btn.sm` `확인` `10분 뒤` `내일 다시` `항목 열기`, each with `aria-label` `<동작>: <제목>` (same in the 알림 modal). A reminder counts as missed (`놓침`) when its time is before the last 1-minute check, or before page open on first check; after a gap of more than 3 minutes (sleep) everything already due is missed. A live alert is also announced through a visually hidden `role=alert` (`#rlive`, `알림 · 제목`). Focus goes to the first `확인` only when nothing else has focus; with a modal open it joins the Tab cycle. Esc (focus inside) or × closes it for this session; the banner keeps the reminder. Slide-in only under `prefers-reduced-motion: no-preference`.
  - Settings › 알림: `스마트 알림 켜기` (default on), `새 항목 기본 알림` toggles (default 7·3·1일 전 + 당일), `시각 알림` (`새 항목 기본 시각` + `없음`, `알림음 켜기` + `소리 확인`, `브라우저 알림 (선택)` + `허용 요청` or its state), `달력 표시` (`달력에 알림 칩 표시`, default on), `알아두기` help.
  - Sound: two 0.18s 880Hz WebAudio beeps on a live (not missed) timed alert. The AudioContext is created on the first click/key press, so before any interaction the browser may stay silent. Tab title alternates `[알림] 제목` / `(N) 평일 업무 달력` every second only while the tab is hidden and a live popup is up. Browser `Notification` is used only when the user granted it and the tab is hidden; every call is guarded and failures are ignored.
  - Data: item fields `remind:number[]` (days before due, 0–60, descending), `rTime` (`HH:MM` or `''`), `rDates:[{d,t,a?}]` (picked dates, `a:1` = confirmed), `rAck`+`rAckT` (latest confirmed **original** date + time; date-only = whole day), `rSnz`+`rSnzT` (hidden until this date/time). Date and time are separate fields so an older HTML copy (which only accepts `YYYY-MM-DD`) can't wipe them. Settings live in `S.style` (`smartRemind`, `remindPreset`, `remindTime`, `remindSound`, `remindChips`).
  - Rules: "N일 전" counts calendar days. Smart alerts move a reminder that lands on a day off (weekend, enabled holiday, 지정일 with 칸 칠하기) back to the nearest earlier working day; the time stays. Picked dates are fixed: never moved (the user chose that day), only warned when they are a day off or after the due date.
- **Recurrence** (v14, `REMINDER_PLAN.md` §14): detail panel `반복 ⓘ` under 알림 — single-select `.seg` `안 함 · 매일 · 매주 · 매월`; then (`.rsub`, 8px gap) 매주: multi-toggle `월…금`; 매월: `13일 · 둘째 금 · 마지막 금 · 말일` (only the ones this occurrence's date allows); `끝` label + `없음 · 횟수 · 날짜` + number (1–400) or date field. One `--muted` 12px summary line (`매주 금 · 33회 중 7번째`; while editing `매월 둘째 금 · 5회`) and, for a shifted occurrence, `원래 12/25(금) → 12/24(목)로 당김` (hand-moved: `…로 옮김 · 이 회차만`). Choices are a **draft** until confirmed: `취소` + `반복 만들기` (`.btn.pri`) for a single item, or the arm button `이후 모두 바꾸기` / `반복 끝내기` (`.btn.danger.arm`) for an occurrence. Field edits apply to this occurrence; `이후 모두에 적용` ⓘ → `취소` `이후 N회에 적용` (arm). Delete on an occurrence arms to `취소` `이 회차만` `이후 모두` (both arm-style, `aria-label` `이 회차만 삭제`/`이후 모두 삭제`); `복제` is hidden while armed so the three stay on one row. Invalid end count/date turns the summary line `.err` (`횟수는 1–400`, `끝 날짜 확인 (…)`) and hides the apply button. New recurring items default to a same-day reminder only. Days off move an occurrence to the **previous** working day only — there is no setting for the direction.
- **Token buttons** `# @ !` + calendar icon: 28px dashed-outline circles that insert syntax into the quick-add field. The date token inserts the next weekday (`내일` when that is a weekday, else `M/D`) and advances one weekday per click.
- **Drop targets**: while dragging a file, the cell / detail panel / day modal under the pointer shows a centered `여기에 놓기` pill (bg fill, 1px dashed cream).
- **Info icon `.ti`**: 22px circle `ⓘ` (32px hit area); hover/focus shows a Bark tooltip (`white-space: pre-line`, 12.5px) rendered as a real `role=tooltip` element. The tooltip is `position:fixed` (so `.db`/`.mb`/`.modal` overflow never clips it) and `placeTt()` positions it on hover/focus/click: left edge at the ⓘ (`.r` = right edge), clamped to 8px inside the viewport, above the ⓘ by default and flipped below when there is no room; `max-width: min(300px, 100vw - 16px)`. It re-places on scroll/resize, and hides (`.tt-off`) if its ⓘ scrolls out of its `.db`/`.mb`. `tools/verify.js` checks every ⓘ at 1440/1280/768/375.

## 7. Text-input & copy rules (anti-wordiness)

1. **Placeholder = a noun, ≤ 4 words.** `항목 추가` · `검색` · `메모` · `하위 항목` · `경로 또는 링크`.
2. **Syntax is taught by icons, not sentences.** Quick-add shows `#` `@` `!` token buttons and one `ⓘ`.
3. **Details go in the tooltip**, one idea per line (date formats, #/@/!, document paste/drag, preview-page limitation).
4. **Hint line under quick-add appears on focus** with the default target (`→ 11월 13일 (금) · @나`), then shows only the parse result while typing (`→ 11/20(금) · #보고 · @나 · 중요도 높음`); empty again on blur.
5. **Empty states ≤ 2 words** (`항목 없음`, `마감 없음`, `분류 없음 ⓘ`, `알림 없음`). Banners one line (`예시 15개  지우기`, `알림 3건 · 지연 1  보기`). Toasts are one short clause (`경로 복사됨 · Win+R에 붙여넣기`, `알림 확인`, `12/8(화)에 다시 알림`, `10분 뒤 다시 알림`, `11/18(수) 09:00 알림 추가`, `오늘부터 기한까지만`, `완료했어요`, `저장 실패 · 백업을 내려받으세요` (at most once per 15 s), `11/13(금)부터 반복 33회 추가`, `이 회차만 삭제`, `이 회차와 이후 12회 삭제`, `이후 20회 바꿈`, `이후 N회에 적용`, `반복 회차 N개 날짜 조정`). Toast box is `width:max-content`, `max-width` min(420px, 100% - 32px), so a toast stays ≤ 2 lines; the file-drop hint is one clause (`원본 경로는 아래 입력란에 붙여넣기`).
6. Settings `p.help` ≤ one short phrase + `ⓘ` when more is needed. No paragraph-length helper text in the main flow.
7. **ⓘ text must fit at 375px**: inside scrolling areas (`.db`, `.mb`) keep tooltip lines short and put the ⓘ after a short phrase (the tooltip is clamped to the viewport, not the panel).

## 8. Ember rules

Allowed: holiday date/label, holiday badge border, error hints. Not allowed: buttons, selected states, links, today marker.

## 9. Wallpaper (canvas PNG, default 1920×1080)

Dark canvas; uppercase English month; `MON–FRI` header; hairline dashed grid (fg 26%, same as `--line`) + 2px dashed outer frame; urgent = cream pill; done = `mute` (fg 66%, same as `--muted`) + strike + `✓`; tag dots read the `--c0…c4` tokens; out-of-month days at 58% (= `--strong`, 6.1:1); today is **not** marked (static image); holiday cells ember @ 16% fill; placement right/center/full to clear desktop icons; bottom 10% reserved for the taskbar.

## 10. Do / Don't

**Do** — keep one cream-filled thing per meaning; use outline for "you are here"; use `✓` + strike together for done; put help behind `ⓘ`.
**Don't** — fill the date and the urgent item with the same cream; dim item text below `--muted`; use solid lines; write sentences in placeholders; use ember on interactive controls.

## 11. Deviations from the ORYZO reference

- System Korean font stack instead of Halyard Display (offline, no installs).
- A slim left rail is allowed (reference: no sidebar) — user-approved, kept text-only and minimal.
- Korean labels; Latin uppercase only for micro-labels.
- Added a second line weight (2px stitch) and Bark-filled selected state; both stay within the reference's "nothing thicker than 2px / Bark is the one elevated solid" limits.
- Photos were tried and removed (not part of the system).

## 12. Changelog

**v15 (PR #4 review fixes)** — recurrence never deletes an occurrence with content (in progress, own memo, checked item, link, picked date, hand-moved); only blank ones go when a rule or day off drops them, and kept ones return when the day off is removed. A done/past occurrence being edited is never moved or deleted by `이후 모두 바꾸기` (it becomes a single item); a live one with content takes over a blank slot. Moved occurrences keep past reminders confirmed. New recurring items default to `당일` only (quick add always; detail only when the reminder equals the preset), and no reminder chip lands on past cells before a series starts. Old-HTML hand moves are detected in `normalize` (`rMoved`). Very old start dates no longer cut the series. Input: end count/date edit keeps the caret and shows `.err`; bad `~매…` tokens error. UI: tooltip comes back after scrolling (Esc state `tt-esc`), arm/draft focus moves to `취소` and back, Esc clears arm/draft first, toast `pointer-events:none`, contextual ⓘ names, `.more` 24px. Details `REMINDER_PLAN.md` §15. No new tokens.

**v14 (recurrence MVP)** — items repeat 평일 매일 / 매주 (several weekdays) / 매월 N일 · 말일 · N번째·마지막 요일, ending never (RMAX) / after N / on a date, capped at 400. Occurrences are pre-created as normal items up to RMAX (`sid` group, `occ` original date, `rec` rule copy, `rMoved` hand-moved flag); a day off (weekend, enabled holiday, painted 지정일) moves an occurrence to the previous working day and the detail panel says so. Detail `반복` section (draft → confirm), `이후 모두에 적용`, delete `이 회차만 / 이후 모두`, chip repeat glyph `#i-rep`, quick-add `~매주금 ~매월15 ~매월말 ~매월둘째금 ~매일`. Holiday/지정일 changes (and 예시 지우기) re-apply every series (done, past and hand-moved occurrences untouched). `normalize` validates `sid` (`[\w-]{1,40}`), `occ`, `rec`; a duplicated `sid+occ` becomes a single item. No new colour tokens.

**v13 (PR #3 review fixes)** — backup JSON is sanitised in `normalize` (item/link/custom ids must match `[\w-]{1,40}` else replaced, a replaced link id drops its file handle; bad `due`/types fall back to empty) and every id put in an HTML attribute goes through `esc`; other tabs' saves are applied through the `storage` event without wiping a focused input; a failed save shows a toast; `rDates` must be real dates; missed-reminder test uses the last 1-minute check; overdue unconfirmed reminders say `기한 지남`, not `확인함`; `.rchip` hit area grows 3px with `::before`; the mini calendar closes when its button scrolls out of the detail body.

**v12 (reminders, picked dates · time · popup · chips)** — `+ 날짜` mini calendar (`.mcal`) to pick fixed reminder dates (with optional time), listed and deletable one by one; item time `rTime` for `N일 전` reminders (kept when smart alerts move the day); timed alert popup `.rpu` (알림 / 놓친 알림, 확인 · 10분 뒤 · 내일 다시 · 항목 열기), WebAudio beep, hidden-tab title blink, optional browser notification; calendar reminder chips `.rchip` (dashed pill, dim when confirmed) with a fixed-position popover `.pop`; day modal `알림 N` list; Settings › 알림 gains 기본 시각, 알림음, 브라우저 알림, 알림 칩. The 1-minute check is aligned to the minute and re-renders when the pending set changes. Detail panel keeps its scroll position across re-renders. No new colour tokens.

**v11 (reminders, stage 1)** — per-item reminders with smart alerts (calendar-day count, moved back off days off), open-time banner, tab-title count, chip bell + `D-n`, reminder modal (확인 / 내일 다시 / 완료), detail `알림` section, Settings › 알림 tab. `TODAY` is re-read on focus/visibility/every minute. `.btn.sm` (28px) added for row actions. Fixed: quick-add items had no `links`, so their detail panel failed until reload.

**v10 (review follow-up)** — one commit per item on `feat/review-fixes`:
1. Detail panel is a grid column at ≥1280px (calendar reflows; THU/FRI and today stay visible); edge is now a 2px stitch.
2. Overdue on the calendar: `D+n` in `--over` (6.2:1), not dimmed, `지연 N` hero stat, `지연` badge in the day modal, chip `aria-label`.
3. Viewport fit: grid fills the space above quick-add, rows `minmax(96px,auto)`, compact hero/banner/quick-add at ≤780px height (1280×720: hero 185→102px), today cell centered on load, hero today line.
4. Focus management: title on open, opener/chip/cell on close, focus kept across re-renders, all-months `+N개 더` jumps then opens the day, month change on Alt+←/→ / PgUp/PgDn.
5. Tooltips are `role=tooltip` + `aria-describedby`; Esc closes only the tooltip; ≥24px hit areas.
6. Settings tabs: `tablist/tab/tabpanel`, arrow keys, no longer clipped (27.8→50.5px row).
7. Discoverability: `여기에 놓기` drop label, date token button, parse hint on focus.
8. P2: ≤2-word empty states, short toasts, help paragraphs → phrase + ⓘ, custom-day default `--c3`, unused tokens removed, `--fs` fallback 14, wallpaper alphas match the app.
9. Input focus: 2px dashed underline + `--focus-tint`.

**v9 (UI/UX review round)** — Opus review findings applied: color-coded categories + status glyphs; stronger today (frame, tinted cell, header, past-day dimming); hover/focus states; keyboard grid + modal focus trap; `--faint` 42→52%, holiday text `#f0661a`; fixed broken `# @ !` buttons; done items no longer show the cream 높음 badge; narrow-screen urgent pill; wallpaper shows tag dots, ✓ for done. (Open items from v9 — detail overlay, overdue on the calendar — closed in v10.)

**v8**
1. **Separators** — introduced the two-tier system; major sections now 2px `--strong` stitches, hairline raised to 26% for legibility.
2. **Hierarchy & visibility** — done items: `--muted` + thick strike + `✓` (was `--faint`, hard to read). Today: outline ring + `TODAY` (was cream fill, identical to urgent pill / adjacent items). Selected controls: Bark fill + border. Out-of-month dimming raised.
3. **Less wording** — short placeholders, `# @ !` token buttons, `ⓘ` tooltips for quick-add, importance, document links, day modal and settings help; hints empty until typing.

**v7** — ORYZO restyle, slim rail, photos removed.
