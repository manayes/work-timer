(() => {
'use strict';

const KEY = 'studytimer.v1';
const COLORS = ['#2f6f5e', '#c2553f', '#3b6fb5', '#b8862b', '#7a5aa6', '#3d8f9c', '#b04d7d', '#5c7a3a'];
// 뽀모도로 빠른 선택: 원조 25/5, 널리 쓰는 50/10, 긴 몰입용 90/20
const PRESETS = [{ focus: 25, brk: 5 }, { focus: 50, brk: 10 }, { focus: 90, brk: 20 }];
const THEMES = ['auto', 'white', 'black', 'navy'];
const CLOCK_STYLES = ['rail', 'disk', 'numbers']; // 시계 모양: 기차역, 원판, 큰 숫자
const THEME_BG = { white: '#f4f3ef', black: '#0c0c0c', navy: '#0e1a2b' };
const SVG_NS = 'http://www.w3.org/2000/svg';
const PLOT_H = 120;      // 막대가 그려지는 영역 높이(px)
const CHART_BASE = 36;   // 차트 아래쪽 여백 + 요일 줄 높이(px)

const ICON = {
  play: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.6v10.8a.6.6 0 0 0 .9.5l8.6-5.4a.6.6 0 0 0 0-1L5.4 2.1a.6.6 0 0 0-.9.5z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.5" y="2.5" width="3.2" height="11" rx="1"/><rect x="9.3" y="2.5" width="3.2" height="11" rx="1"/></svg>',
  more: '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="3.5" r="1.5"/><circle cx="9" cy="9" r="1.5"/><circle cx="9" cy="14.5" r="1.5"/></svg>',
};

const $ = (s) => document.querySelector(s);

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;            // 상수 아이콘 전용
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    el.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return el;
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ---------- 상태 ---------- */

function defaults() {
  return {
    subjects: [{ id: 's-' + uid(), name: '기본 업무', color: COLORS[0], archived: false }],
    sessions: [],
    running: null,   // { subjectId, start, limit|null }
    rest: null,      // { start, dur }
    settings: {
      goalMin: 360, mode: 'stopwatch', focusMin: 25, breakMin: 5,
      sound: true, vibrate: true, keepAwake: true, dayStart: 0, theme: 'auto',
      clockStyle: 'rail', weather: false,
    },
  };
}

const num = (v, min, max, def) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};

function normalize(d) {
  const base = defaults();
  if (!d || typeof d !== 'object') return base;
  const out = base;

  if (Array.isArray(d.subjects)) {
    const subs = d.subjects
      .filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string' && s.name.trim())
      .map((s) => ({
        id: s.id,
        name: s.name.trim().slice(0, 20),
        color: typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : COLORS[0],
        archived: !!s.archived,
      }));
    if (subs.length) out.subjects = subs;
  }
  if (Array.isArray(d.sessions)) {
    out.sessions = d.sessions
      .filter((x) => x && typeof x.subjectId === 'string' && Number.isFinite(x.start) && Number.isFinite(x.end) && x.end > x.start)
      .map((x) => ({ id: String(x.id || uid()), subjectId: x.subjectId, start: x.start, end: x.end, manual: !!x.manual }));
  }
  const s = d.settings || {};
  out.settings = {
    goalMin: Math.round(num(s.goalMin, 0, 1440, 360)),
    mode: ['pomodoro', 'clock'].includes(s.mode) ? s.mode : 'stopwatch',
    focusMin: Math.round(num(s.focusMin, 1, 180, 25)),
    breakMin: Math.round(num(s.breakMin, 1, 60, 5)),
    sound: s.sound !== false,
    vibrate: s.vibrate !== false,
    keepAwake: s.keepAwake !== false,
    dayStart: Math.round(num(s.dayStart, 0, 6, 0)),
    theme: THEMES.includes(s.theme) ? s.theme : 'auto',
    clockStyle: CLOCK_STYLES.includes(s.clockStyle) ? s.clockStyle : 'rail',
    weather: s.weather === true,
  };
  const r = d.running;
  if (r && Number.isFinite(r.start) && out.subjects.some((x) => x.id === r.subjectId && !x.archived)) {
    out.running = { subjectId: r.subjectId, start: r.start, limit: Number.isFinite(r.limit) && r.limit > 0 ? r.limit : null };
  }
  const b = d.rest;
  if (b && Number.isFinite(b.start) && Number.isFinite(b.dur) && b.dur > 0) out.rest = { start: b.start, dur: b.dur };
  return out;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? normalize(JSON.parse(raw)) : defaults();
  } catch {
    return defaults();
  }
}

function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    toast('기록을 저장하지 못했습니다. 저장 공간을 확인하세요.');
  }
}

let state = load();
let view = 'timer';
let todayTs = 0;          // 오늘(업무일) 시작 시각
let todayDone = null;     // 오늘 끝난 세션 합계 캐시
let statsDay = null;      // 통계에서 선택한 날
let statsRenderedAt = 0;
const timeEls = new Map(); // subjectId -> 시간 표시 요소

/* ---------- 시간 계산 ---------- */

function dayStartTs(ts) {
  const off = state.settings.dayStart;
  const d = new Date(ts - off * 3600000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), off).getTime();
}
function addDays(dayTs, n) {
  const off = state.settings.dayStart;
  const d = new Date(dayTs);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, off).getTime();
}
function weekStart(dayTs) {
  const dow = (new Date(dayTs).getDay() + 6) % 7; // 월요일 = 0
  return addDays(dayTs, -dow);
}
const overlap = (s, e, a, b) => Math.max(0, Math.min(e, b) - Math.max(s, a));

function runEnd(t) {
  const r = state.running;
  return r.limit ? Math.min(t, r.start + r.limit) : t;
}

// 하루치 집계. t를 주면 진행 중인 세션도 포함한다.
function computeDay(a, t) {
  const b = addDays(a, 1);
  const by = new Map();
  const list = [];
  let total = 0;
  const add = (id, ms) => { by.set(id, (by.get(id) || 0) + ms); total += ms; };
  for (const s of state.sessions) {
    const o = overlap(s.start, s.end, a, b);
    if (o > 0) { add(s.subjectId, o); list.push({ ...s, ms: o }); }
  }
  if (t != null && state.running) {
    const o = overlap(state.running.start, runEnd(t), a, b);
    if (o > 0) add(state.running.subjectId, o);
  }
  list.sort((x, y) => x.start - y.start);
  return { total, by, list };
}

/* ---------- 표시 형식 ---------- */

const p2 = (n) => String(n).padStart(2, '0');

function fmtClock(ms) {
  const s = Math.floor(ms / 1000);
  return `${p2(Math.floor(s / 3600))}:${p2(Math.floor(s / 60) % 60)}:${p2(s % 60)}`;
}
function fmtCountdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${p2(Math.floor(s / 60))}:${p2(s % 60)}`;
}
function fmtDur(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return ms >= 1000 ? '1분 미만' : '0분';
  const hh = Math.floor(m / 60), mm = m % 60;
  return hh ? (mm ? `${hh}시간 ${mm}분` : `${hh}시간`) : `${mm}분`;
}
function fmtShort(ms) {
  const m = Math.floor(ms / 60000);
  return m < 1 ? '' : `${Math.floor(m / 60)}:${p2(m % 60)}`;
}
function fmtGoal(min) {
  const hh = Math.floor(min / 60), mm = min % 60;
  return hh ? (mm ? `${hh}시간 ${mm}분` : `${hh}시간`) : `${mm}분`;
}
const dateLong = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });
const dateMid = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
const timeNow = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });
const hm = (ts) => { const d = new Date(ts); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const md = (ts) => { const d = new Date(ts); return `${d.getMonth() + 1}.${d.getDate()}`; };

function subj(id) {
  return state.subjects.find((s) => s.id === id) || { id, name: '삭제된 업무', color: '#8a8780', archived: true };
}

/* ---------- 타이머 동작 ---------- */

function commit() {
  todayDone = null;
  save();
  render();
}

function endRun(t) {
  const r = state.running;
  if (!r) return;
  const end = runEnd(t);
  if (end - r.start >= 1000) {
    state.sessions.push({ id: uid(), subjectId: r.subjectId, start: r.start, end, manual: false });
  }
  state.running = null;
}

function toggle(subjectId) {
  primeAudio();
  const t = Date.now();
  const same = state.running && state.running.subjectId === subjectId;
  endRun(t);
  state.rest = null;
  if (!same) {
    state.running = {
      subjectId,
      start: t,
      limit: state.settings.mode === 'pomodoro' ? state.settings.focusMin * 60000 : null,
    };
  }
  commit();
}

// 진행 중인 시간을 기록하지 않고 버린 뒤, 같은 업무를 처음부터 다시 시작한다.
// 앞서 기록된 오늘 시간과 통계는 그대로 둔다.
async function restartRun() {
  const r = state.running;
  if (!r) return;
  const used = runEnd(Date.now()) - r.start;
  if (used >= 60000) {
    const ok = await ask(`${subj(r.subjectId).name} · 이번 ${fmtDur(used)}을 기록하지 않고\n처음부터 다시 시작할까요?`, '다시 시작');
    // 확인 창이 떠 있는 동안 타이머가 끝났거나 바뀌었으면 아무것도 하지 않는다.
    if (!ok || state.running !== r) return;
  }
  primeAudio();
  state.running = { subjectId: r.subjectId, start: Date.now(), limit: r.limit };
  state.rest = null;
  commit();
  toast('처음부터 다시 시작합니다.');
}

function tick() {
  const t = Date.now();
  const r = state.running;

  if (r && r.limit && t >= r.start + r.limit) {
    const endAt = r.start + r.limit;
    const dur = state.settings.breakMin * 60000;
    endRun(t);
    state.rest = t < endAt + dur ? { start: endAt, dur } : null;
    commit();
    announce('집중 시간이 끝났어요. 잠깐 쉬어 가요.', t - endAt < 5000);
    return;
  }
  if (state.rest && t >= state.rest.start + state.rest.dur) {
    const late = t - (state.rest.start + state.rest.dur);
    state.rest = null;
    commit();
    announce('휴식이 끝났어요. 다시 시작해 볼까요?', late < 5000);
    return;
  }
  if (dayStartTs(t) !== todayTs) { todayDone = null; render(); return; }

  // 휴대폰이 화면 켜짐을 풀어 버렸으면 10초마다 다시 건다.
  if (!wakeLock && t - wakeLastTry > 10000 && wantAwake()) syncWakeLock();

  if (view === 'timer') paint(t);
  else if (view === 'stats' && state.running && t - statsRenderedAt > 30000) renderStats();
}

/* ---------- 타이머 화면 ---------- */

function renderTimer() {
  const t = Date.now();
  todayTs = dayStartTs(t);
  if (!todayDone) todayDone = computeDay(todayTs);

  $('#today-date').textContent = dateLong.format(todayTs);

  const busy = !!(state.running || state.rest);
  document.querySelectorAll('[data-mode]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.mode === state.settings.mode));
    b.disabled = busy;
  });
  $('#skip-rest').hidden = !state.rest;
  $('#reset-run').hidden = !state.running;

  const presets = $('#presets');
  presets.hidden = state.settings.mode !== 'pomodoro';
  if (!presets.hidden) {
    const { focusMin, breakMin } = state.settings;
    const isCurrent = (p) => p.focus === focusMin && p.brk === breakMin;
    // 설정에서 직접 정한 시간이 목록에 없으면 그 값도 함께 보여 준다.
    const list = PRESETS.some(isCurrent) ? PRESETS : [...PRESETS, { focus: focusMin, brk: breakMin }];
    presets.replaceChildren(...list.map((p) => h('button', {
      type: 'button', class: 'chip', disabled: busy,
      'aria-pressed': String(isCurrent(p)),
      'aria-label': `집중 ${p.focus}분, 휴식 ${p.brk}분`,
      onclick: () => { state.settings.focusMin = p.focus; state.settings.breakMin = p.brk; commit(); },
    }, h('b', null, `${p.focus}분`), h('small', null, `휴식 ${p.brk}분`))));
  }

  timeEls.clear();
  const rows = state.subjects.filter((s) => !s.archived).map((s) => {
    const active = !!state.running && state.running.subjectId === s.id;
    const time = h('span', { class: 'subject-time' });
    timeEls.set(s.id, time);
    const play = h('span', { class: 'play', html: active ? ICON.pause : ICON.play });
    const dot = h('span', { class: 'dot' });
    dot.style.setProperty('--c', s.color);
    return h('li', { class: 'subject' + (active ? ' active' : '') },
      h('button', {
        type: 'button', class: 'subject-main',
        'aria-label': `${s.name} ${active ? '멈추기' : '시작하기'}`,
        'aria-pressed': String(active),
        onclick: () => toggle(s.id),
      }, play, h('span', { class: 'subject-name' }, dot, h('span', null, s.name)), time),
      h('button', {
        type: 'button', class: 'subject-more', 'aria-label': `${s.name} 수정`, html: ICON.more,
        onclick: () => openSubject(s),
      }));
  });
  $('#subjects').replaceChildren(...rows);
  paint(t);
}

function paint(t) {
  if (!todayDone) return;
  const a = todayTs, b = addDays(a, 1);
  const r = state.running;
  const runMs = r ? overlap(r.start, runEnd(t), a, b) : 0;
  const total = todayDone.total + runMs;
  const goalMs = state.settings.goalMin * 60000;

  // 타이머(뽀모도로·휴식)는 원판: value = 남은 시간, max = 한 바퀴 크기.
  // 스톱워치는 디지털 숫자판으로 오늘 누적 시간을 보여 준다.
  let label, big, sub, value, max, shown = 0, digital = false, clock = false;
  const today = `오늘 ${fmtDur(total)}`;
  const hero = document.querySelector('.hero');
  hero.classList.toggle('is-rest', !!state.rest);
  hero.classList.toggle('is-running', !!r);

  if (state.rest) {
    const left = Math.max(0, state.rest.start + state.rest.dur - t);
    label = '휴식 중';
    big = fmtCountdown(left);
    sub = today;
    value = left;
    max = timerScale(state.rest.dur);
  } else if (r && r.limit) {
    const left = Math.max(0, r.start + r.limit - t);
    label = `${subj(r.subjectId).name} 집중`;
    big = fmtCountdown(left);
    sub = today;
    value = left;
    max = timerScale(r.limit);
  } else if (!r && state.settings.mode === 'pomodoro') {
    value = state.settings.focusMin * 60000;
    max = timerScale(value);
    label = `집중 ${state.settings.focusMin}분`;
    big = fmtCountdown(value);
    sub = today;
  } else if (state.settings.mode === 'clock') {
    // 시계 모드: 현재 시각. 업무를 누르면 스톱워치처럼 기록되고, 아래 줄에 진행 시간이 나온다.
    clock = true;
    big = timeNow.format(t);
    if (r) {
      label = `${subj(r.subjectId).name} 진행 중`;
      sub = `이번 ${fmtClock(Math.max(0, t - r.start))} · ${today}`;
    } else {
      label = '현재 시각';
      sub = today;
    }
  } else {
    // 도는 동안 큰 숫자는 이번 세션(리셋하면 0부터), 멈춰 있으면 오늘 누적 시간.
    const progress = goalMs ? total / goalMs : 0;
    const goalText = !goalMs ? ''
      : total >= goalMs ? `목표 ${fmtGoal(state.settings.goalMin)} 달성`
      : `목표 ${fmtGoal(state.settings.goalMin)} · ${Math.floor(progress * 100)}%`;
    if (r) {
      label = `${subj(r.subjectId).name} 진행 중`;
      shown = Math.max(0, t - r.start);
      sub = goalText ? `${today} · ${goalText}` : today;
    } else {
      label = '오늘 업무 시간';
      shown = total;
      sub = goalText;
    }
    big = fmtClock(shown);
    digital = true;
  }

  $('#hero-label').textContent = label;
  $('#hero-big').textContent = big;
  $('#hero-sub').textContent = sub;

  document.querySelector('.dial').hidden = digital || clock;
  $('#digital').hidden = !digital;
  $('#clockface').hidden = !clock;
  $('#hero-big').hidden = digital; // 숫자판에 이미 크게 나오므로 아래 숫자는 숨긴다

  renderWeather();
  if (clock && state.settings.weather) refreshWeather(false);

  if (clock) {
    const face = $('#clockface');
    if (face.dataset.style !== state.settings.clockStyle) {
      face.dataset.style = state.settings.clockStyle;
      clearTimeout(clockTimer);
      clockTimer = 0; // 모양이 바뀌면 바로 다시 그린다
    }
    startClock();
  } else if (digital) {
    const s = Math.floor(shown / 1000);
    $('#dg-h').textContent = p2(Math.floor(s / 3600));
    $('#dg-m').textContent = p2(Math.floor(s / 60) % 60);
    $('#dg-s').textContent = p2(s % 60);
    // 숫자판 아래 막대: 하루 목표까지 얼마나 찼는지
    $('#dg-goal').hidden = !goalMs;
    if (goalMs) {
      $('#dg-fill').style.width = `${Math.min(100, (total / goalMs) * 100).toFixed(2)}%`;
      $('#dg-goal-label').textContent = `목표 ${fmtGoal(state.settings.goalMin)}`;
    }
  } else {
    setScale(max, 60000);
    setDisk(value / max);
  }

  for (const [id, el] of timeEls) {
    const ms = (todayDone.by.get(id) || 0) + (r && r.subjectId === id ? runMs : 0);
    el.textContent = fmtClock(ms);
  }
}

/* ---------- 아날로그 다이얼 ---------- */

// 원판형 타이머: 숫자는 12시 방향 0에서 시작해 반시계 방향으로 커지고,
// 색 원판이 0부터 현재 값까지를 채운다. 원판 끝이 가리키는 숫자가 곧 현재 값이다.
const DISK_R = 96;
const numEls = [];
let dialKey = '';
let diskShown = 0;    // 지금 그려진 비율 (0~1)
let diskTarget = 0;
let diskAnim = 0;

// 반시계 방향으로 frac(0~1)만큼 돈 지점의 좌표
function dialPoint(frac, radius) {
  const rad = frac * 2 * Math.PI;
  return [150 - radius * Math.sin(rad), 150 - radius * Math.cos(rad)];
}

/* ---------- 시계 모드 (현재 시각) ---------- */

function buildClockface() {
  const el = (tag, attrs, text) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (text) node.textContent = text;
    return node;
  };
  const tickRing = (target, cls, r1, r2Major, r2Minor, every) => {
    for (let i = 0; i < 60; i++) {
      const major = i % 5 === 0;
      if (!major && !every) continue;
      target.append(el('line', {
        class: cls(major),
        x1: 150, y1: 150 - r1, x2: 150, y2: 150 - (major ? r2Major : r2Minor),
        transform: `rotate(${i * 6} 150 150)`,
      }));
    }
  };
  // 기차역: 굵은 시 눈금 + 분 눈금
  tickRing($('#cf-ticks'), (m) => (m ? 'cf-tick-h' : 'cf-tick-m'), 138, 110, 128, true);
  // 원판: 앱 타이머 원판과 같은 눈금
  tickRing($('#cfd-ticks'), (m) => (m ? 't-major' : 't-minor'), 136, 122, 129, true);
  // 큰 숫자: 테두리 쪽 가는 눈금 + 1~12
  tickRing($('#cfn-ticks'), (m) => (m ? 't-major' : 't-minor'), 140, 130, 135, true);
  const nums = $('#cfn-nums');
  for (let n = 1; n <= 12; n++) {
    const rad = (n * 30 * Math.PI) / 180;
    nums.append(el('text', {
      class: 'cfn-num',
      x: (150 + 108 * Math.sin(rad)).toFixed(1),
      y: (150 - 108 * Math.cos(rad)).toFixed(1),
    }, String(n)));
  }
}

const CFD_R = 112; // 원판 시계의 원판 반지름

// 배터리를 아끼려고 초침은 1초에 한 번 '똑딱' 움직인다.
// 시계가 화면에 보이는 동안만, 매초 0밀리초 직후에 맞춰 고른 모양의 바늘만 그린다.
let clockTimer = 0;
function clockFrame() {
  clockTimer = 0;
  const face = $('#clockface');
  if (view !== 'timer' || face.hidden || document.visibilityState !== 'visible') return;
  const d = new Date();
  const sec = d.getSeconds();
  const min = d.getMinutes() + sec / 60;
  const hr = (d.getHours() % 12) + min / 60;
  const rot = (deg) => `rotate(${deg.toFixed(2)} 150 150)`;
  const style = face.dataset.style;
  if (style === 'disk') {
    // 12시에서 시계 방향으로, 이번 시간에 지난 분만큼 원판을 채운다.
    const frac = min / 60;
    let path = '';
    if (frac > 0.0005) {
      const a = frac * 2 * Math.PI;
      const x = 150 + CFD_R * Math.sin(a);
      const y = 150 - CFD_R * Math.cos(a);
      path = `M150 150L150 ${150 - CFD_R}A${CFD_R} ${CFD_R} 0 ${frac > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`;
    }
    $('#cfd-disk').setAttribute('d', path);
    $('#cfd-hour').setAttribute('transform', rot(hr * 30));
  } else if (style === 'numbers') {
    $('#cfn-sec').setAttribute('transform', rot(sec * 6));
    $('#cfn-min').setAttribute('transform', rot(min * 6));
    $('#cfn-hour').setAttribute('transform', rot(hr * 30));
  } else {
    $('#cf-sec').setAttribute('transform', rot(sec * 6));
    $('#cf-min').setAttribute('transform', rot(min * 6));
    $('#cf-hour').setAttribute('transform', rot(hr * 30));
  }
  clockTimer = setTimeout(clockFrame, 1000 - d.getMilliseconds() + 5);
}
function startClock() {
  if (!clockTimer) clockFrame();
}

function buildDial() {
  const el = (tag, attrs) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  };
  const ticks = $('#dial-ticks');
  const nums = $('#dial-nums');
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    ticks.append(el('line', {
      class: major ? 't-major' : 't-minor',
      x1: 150, y1: 48, x2: 150, y2: major ? 36 : 42,
      transform: `rotate(${i * 6} 150 150)`,
    }));
  }
  for (let i = 0; i < 12; i++) {
    const [x, y] = dialPoint(i / 12, 131);
    const n = el('text', { class: 'd-num', x: x.toFixed(1), y: y.toFixed(1) });
    nums.append(n);
    numEls.push(n);
  }
}

// 한 바퀴가 maxMs, 숫자 단위가 unitMs(분 또는 시간)인 눈금으로 맞춘다.
function setScale(maxMs, unitMs) {
  const key = `${maxMs}/${unitMs}`;
  if (key === dialKey) return;
  dialKey = key;
  numEls.forEach((n, i) => { n.textContent = String(Math.round((i * maxMs) / 12 / unitMs)); });
}

function drawDisk(frac) {
  diskShown = frac;
  let d = '';
  if (frac >= 0.9995) {
    d = `M150 ${150 - DISK_R}A${DISK_R} ${DISK_R} 0 1 0 150 ${150 + DISK_R}A${DISK_R} ${DISK_R} 0 1 0 150 ${150 - DISK_R}Z`;
  } else if (frac > 0.0005) {
    const [x, y] = dialPoint(frac, DISK_R);
    d = `M150 150L150 ${150 - DISK_R}A${DISK_R} ${DISK_R} 0 ${frac > 0.5 ? 1 : 0} 0 ${x.toFixed(2)} ${y.toFixed(2)}Z`;
  }
  $('#dial-disk').setAttribute('d', d);
  $('#dial-handle').setAttribute('transform', `rotate(${(-frac * 360).toFixed(2)} 150 150)`);
}

// 값이 크게 바뀌면(시간 선택, 시작/정지) 원판이 부드럽게 따라가고, 평소에는 바로 그린다.
function setDisk(frac) {
  frac = Math.min(1, Math.max(0, frac));
  if (frac === diskTarget) return;
  diskTarget = frac;
  cancelAnimationFrame(diskAnim);
  const from = diskShown;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (Math.abs(frac - from) < 0.01 || reduce || document.visibilityState !== 'visible') { drawDisk(frac); return; }
  const t0 = performance.now();
  const step = (now) => {
    const p = Math.min(1, (now - t0) / 420);
    drawDisk(from + (frac - from) * (1 - Math.pow(1 - p, 3)));
    if (p < 1) diskAnim = requestAnimationFrame(step);
  };
  diskAnim = requestAnimationFrame(step);
}

// 타이머 길이에 맞는 눈금: 60분까지는 60분판, 그 이상은 120분·180분판
function timerScale(ms) {
  return ms <= 3600000 ? 3600000 : ms <= 7200000 ? 7200000 : 10800000;
}

function applyTheme() {
  const pick = state.settings.theme;
  const dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = pick === 'auto' ? (dark ? 'black' : 'white') : pick;
  if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_BG[theme]);
}

/* ---------- 통계 화면 ---------- */

function renderStats() {
  const t = Date.now();
  statsRenderedAt = t;
  const today = dayStartTs(t);
  if (statsDay == null || statsDay > today) statsDay = today;
  statsDay = dayStartTs(statsDay + 12 * 3600000); // 하루 시작 시각이 바뀌었을 때 보정

  const mon = weekStart(statsDay);
  const days = Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  const data = days.map((d) => (d > today ? null : computeDay(d, t)));
  const past = data.filter(Boolean);
  const weekTotal = past.reduce((n, d) => n + d.total, 0);

  $('#week-label').textContent = `${md(days[0])} – ${md(days[6])}`;
  $('#week-next').disabled = addDays(mon, 7) > today;
  $('#week-total').textContent = fmtDur(weekTotal);
  $('#week-avg').textContent = fmtDur(past.length ? weekTotal / past.length : 0);

  const goalMs = state.settings.goalMin * 60000;
  const maxDay = Math.max(...past.map((d) => d.total), 0);
  const scale = Math.max(maxDay, goalMs, 3600000);
  const dows = ['월', '화', '수', '목', '금', '토', '일'];

  const cols = days.map((d, i) => {
    const info = data[i];
    const ms = info ? info.total : 0;
    const bar = h('span', { class: 'bar' });
    bar.style.height = `${ms > 0 ? Math.max(3, Math.round((ms / scale) * PLOT_H)) : 0}px`;
    const plot = h('span', { class: 'col-plot' }, h('span', { class: 'col-val' }, fmtShort(ms)), bar);
    plot.style.height = `${PLOT_H + 18}px`;
    return h('button', {
      type: 'button',
      class: 'col' + (d === today ? ' today' : ''),
      disabled: !info,
      'aria-pressed': String(d === statsDay),
      'aria-label': `${dateLong.format(d)} ${info ? fmtDur(ms) : '기록 없음'}`,
      onclick: () => { statsDay = d; renderStats(); },
    }, plot, h('span', { class: 'col-dow' }, h('span', null, dows[i])));
  });

  const chart = $('#chart');
  chart.replaceChildren(...cols);
  if (goalMs) {
    const line = h('div', { class: 'goal-line' }, h('span', null, '목표'));
    line.style.bottom = `${CHART_BASE + Math.round((goalMs / scale) * PLOT_H)}px`;
    chart.append(line);
  }

  // 선택한 날 상세
  const sel = computeDay(statsDay, t);
  $('#day-title').textContent = `${dateMid.format(statsDay)} · ${fmtDur(sel.total)}`;

  const entries = [...sel.by.entries()].sort((x, y) => y[1] - x[1]);
  const top = entries.length ? entries[0][1] : 1;
  const bd = entries.map(([id, ms]) => {
    const s = subj(id);
    const dot = h('span', { class: 'dot' });
    dot.style.setProperty('--c', s.color);
    const fill = h('div', { class: 'bd-fill' });
    fill.style.setProperty('--c', s.color);
    fill.style.width = `${Math.max(2, (ms / top) * 100)}%`;
    return h('li', null,
      h('div', { class: 'bd-head' }, dot, h('span', { class: 'bd-name' }, s.name), h('span', { class: 'bd-time' }, fmtDur(ms))),
      h('div', { class: 'bd-track' }, fill));
  });
  const bdEl = $('#day-subjects');
  if (bd.length) {
    bdEl.className = 'breakdown';
    bdEl.replaceChildren(...bd);
  } else {
    bdEl.className = 'empty';
    bdEl.replaceChildren(h('li', null, '이 날은 기록이 없습니다.'));
  }

  const log = sel.list.map((x) => {
    const s = subj(x.subjectId);
    return h('li', null,
      h('span', { class: 'log-when' }, x.manual ? '직접 입력' : `${hm(x.start)}–${hm(x.end)}`),
      h('span', { class: 'log-name' }, s.name),
      h('span', { class: 'log-dur' }, fmtDur(x.ms)),
      h('button', {
        type: 'button', class: 'log-del', 'aria-label': `${s.name} 기록 삭제`,
        onclick: async () => {
          if (!(await ask(`${s.name} · ${fmtDur(x.end - x.start)} 기록을 삭제할까요?`, '삭제'))) return;
          state.sessions = state.sessions.filter((y) => y.id !== x.id);
          commit();
        },
      }, '×'));
  });
  $('#day-log').replaceChildren(...log);
}

/* ---------- 설정 화면 ---------- */

function renderSettings() {
  const s = state.settings;
  document.querySelectorAll('[data-theme-opt]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.themeOpt === s.theme));
  });
  document.querySelectorAll('[data-clock-opt]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.clockOpt === s.clockStyle));
  });
  $('#set-goal').value = String(s.goalMin / 60);
  $('#set-focus').value = String(s.focusMin);
  $('#set-break').value = String(s.breakMin);
  $('#set-sound').checked = s.sound;
  $('#set-vibrate').checked = s.vibrate;
  $('#set-awake').checked = s.keepAwake;
  $('#set-weather').checked = s.weather;
  $('#weather-refresh').disabled = !s.weather;
  $('#set-daystart').value = String(s.dayStart);
}

function bindSettings() {
  const sel = $('#set-daystart');
  for (let i = 0; i <= 6; i++) sel.append(h('option', { value: String(i) }, i === 0 ? '자정' : `오전 ${i}시`));

  const set = (patch) => { Object.assign(state.settings, patch); commit(); };
  $('#set-goal').addEventListener('change', (e) => set({ goalMin: Math.round(num(e.target.value, 0, 24, 6) * 60) }));
  $('#set-focus').addEventListener('change', (e) => set({ focusMin: Math.round(num(e.target.value, 1, 180, 25)) }));
  $('#set-break').addEventListener('change', (e) => set({ breakMin: Math.round(num(e.target.value, 1, 60, 5)) }));
  $('#set-sound').addEventListener('change', (e) => { primeAudio(); set({ sound: e.target.checked }); if (e.target.checked) beep(); });  $('#set-vibrate').addEventListener('change', (e) => set({ vibrate: e.target.checked }));
  $('#set-awake').addEventListener('change', (e) => set({ keepAwake: e.target.checked }));
  // 날씨를 켜는 순간(사용자가 누른 직후) 위치 권한을 묻고 바로 받아 온다.
  $('#set-weather').addEventListener('change', (e) => {
    set({ weather: e.target.checked });
    if (e.target.checked) refreshWeather(true);
  });
  $('#weather-refresh').addEventListener('click', async () => {
    await refreshWeather(true);
    if (wxError === 'denied') toast('위치 권한이 꺼져 있습니다. 휴대폰 설정에서 허용해 주세요.');
    else if (wxError) toast('날씨를 받지 못했습니다. 인터넷 연결을 확인해 주세요.');
    else toast('날씨를 새로 받았습니다.');
  });
  sel.addEventListener('change', (e) => set({ dayStart: Math.round(num(e.target.value, 0, 6, 0)) }));
  document.querySelectorAll('[data-theme-opt]').forEach((b) => {
    b.addEventListener('click', () => set({ theme: b.dataset.themeOpt }));
  });
  document.querySelectorAll('[data-clock-opt]').forEach((b) => {
    b.addEventListener('click', () => set({ clockStyle: b.dataset.clockOpt }));
  });

  $('#export').addEventListener('click', exportData);
  $('#import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', importData);
  $('#reset').addEventListener('click', async () => {
    if (!(await ask('모든 업무와 기록을 지웁니다.\n되돌릴 수 없습니다. 계속할까요?', '모두 지우기'))) return;
    state = defaults();
    statsDay = null;
    commit();
    toast('초기화했습니다.');
  });
}

async function exportData() {
  const d = new Date();
  const name = `study-timer-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}.json`;
  const json = JSON.stringify({ ...state, running: null, rest: null }, null, 1);
  const blob = new Blob([json], { type: 'application/json' });
  try {
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: '업무 타이머 백업' });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function importData(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.subjects) || !Array.isArray(data.sessions)) throw new Error('shape');
  } catch {
    toast('업무 타이머 백업 파일이 아닙니다.');
    return;
  }
  if (!(await ask(`지금 기록을 백업 파일 내용으로 바꿉니다.\n(기록 ${data.sessions.length}개) 계속할까요?`, '가져오기'))) return;
  endRun(Date.now());
  state = normalize({ ...data, running: null, rest: null });
  statsDay = null;
  commit();
  toast('백업을 가져왔습니다.');
}

/* ---------- 대화상자 ---------- */

function ask(message, okLabel) {
  const dlg = $('#dlg-confirm');
  $('#confirm-msg').textContent = message;
  $('#confirm-ok').textContent = okLabel || '확인';
  return new Promise((resolve) => {
    dlg.returnValue = '';
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.showModal();
  });
}

let editing = null;   // 수정 중인 업무 (없으면 새 업무)
let pickedColor = COLORS[0];

function paintSwatches() {
  const box = $('#subject-colors');
  box.replaceChildren(...COLORS.map((c, i) => {
    const b = h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(c === pickedColor), 'aria-label': `색 ${i + 1}`,
      onclick: () => { pickedColor = c; paintSwatches(); },
    });
    b.style.setProperty('--c', c);
    return b;
  }));
}

function openSubject(s) {
  editing = s || null;
  const used = state.subjects.filter((x) => !x.archived).map((x) => x.color);
  pickedColor = s ? s.color : (COLORS.find((c) => !used.includes(c)) || COLORS[0]);
  $('#dlg-subject-title').textContent = s ? '업무 수정' : '업무 추가';
  $('#subject-name').value = s ? s.name : '';
  $('#subject-delete').hidden = !s;
  paintSwatches();
  $('#dlg-subject').showModal();
}

function bindDialogs() {
  document.querySelectorAll('dialog').forEach((dlg) => {
    dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close('cancel')));
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); });
  });

  $('#dlg-confirm form').addEventListener('submit', (e) => { e.preventDefault(); $('#dlg-confirm').close('ok'); });

  $('#dlg-subject form').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#subject-name').value.trim().slice(0, 20);
    if (!name) return;
    if (editing) { editing.name = name; editing.color = pickedColor; }
    else state.subjects.push({ id: 's-' + uid(), name, color: pickedColor, archived: false });
    $('#dlg-subject').close('ok');
    commit();
  });

  $('#subject-delete').addEventListener('click', async () => {
    const s = editing;
    $('#dlg-subject').close('cancel');
    if (!s) return;
    if (!(await ask(`‘${s.name}’ 업무를 삭제할까요?\n지난 기록은 통계에 그대로 남습니다.`, '삭제'))) return;
    if (state.running && state.running.subjectId === s.id) endRun(Date.now());
    const used = state.sessions.some((x) => x.subjectId === s.id);
    if (used) s.archived = true;
    else state.subjects = state.subjects.filter((x) => x.id !== s.id);
    commit();
  });

  $('#add-manual').addEventListener('click', () => {
    const subs = state.subjects.filter((s) => !s.archived);
    if (!subs.length) { toast('먼저 업무를 추가하세요.'); return; }
    $('#manual-day').textContent = dateLong.format(statsDay);
    $('#manual-subject').replaceChildren(...subs.map((s) => h('option', { value: s.id }, s.name)));
    $('#manual-min').value = '';
    $('#dlg-manual').showModal();
  });

  $('#dlg-manual form').addEventListener('submit', (e) => {
    e.preventDefault();
    const min = Math.round(num($('#manual-min').value, 0, 1440, 0));
    const id = $('#manual-subject').value;
    if (min < 1 || !id) return;
    state.sessions.push({ id: uid(), subjectId: id, start: statsDay, end: statsDay + min * 60000, manual: true });
    $('#dlg-manual').close('ok');
    commit();
  });
}

/* ---------- 알림 · 화면 켜짐 ---------- */

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

let actx = null;
function primeAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    actx = actx || new AC();
    if (actx.state === 'suspended') actx.resume();
  } catch { /* 소리 없이 계속 */ }
}
function beep() {
  if (!actx) return;
  try {
    const t0 = actx.currentTime + 0.02;
    [784, 988, 1175].forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      const at = t0 + i * 0.26;
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
      o.connect(g).connect(actx.destination);
      o.start(at);
      o.stop(at + 0.55);
    });
  } catch { /* 무시 */ }
}
function announce(msg, alarm) {
  toast(msg);
  if (!alarm) return;
  if (state.settings.sound) beep();
  if (state.settings.vibrate && navigator.vibrate) { try { navigator.vibrate([250, 120, 250, 120, 400]); } catch { /* 무시 */ } }
}

let wakeLock = null;
let wakeBusy = false;
let wakeBlocked = false;  // 휴대폰이 요청을 거절함(절전 모드 등)
let wakeLastTry = 0;

// 화면을 켜 둘 때: 타이머·휴식이 도는 동안, 그리고 시계 화면을 보고 있는 동안.
function wantAwake() {
  if (!state.settings.keepAwake || document.visibilityState !== 'visible') return false;
  return !!(state.running || state.rest) || (state.settings.mode === 'clock' && view === 'timer');
}

async function syncWakeLock() {
  if (wakeBusy) return;
  const want = wantAwake();
  wakeBusy = true;
  try {
    if (want && !wakeLock && 'wakeLock' in navigator) {
      wakeLastTry = Date.now();
      const lock = await navigator.wakeLock.request('screen');
      // 휴대폰이 스스로 풀어 버리면 tick()이 다시 건다.
      lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; renderAwakeStatus(); });
      wakeLock = lock;
      wakeBlocked = false;
    } else if (!want && wakeLock) {
      const lock = wakeLock;
      wakeLock = null;
      await lock.release();
    }
  } catch {
    wakeBlocked = want; // 지원하지 않거나 거부됨
  }
  wakeBusy = false;
  renderAwakeStatus();
  if (wantAwake() !== want) syncWakeLock(); // 기다리는 사이 상황이 바뀌었으면 한 번 더
}

function renderAwakeStatus() {
  const el = $('#awake-status');
  if (!el) return;
  let msg = '';
  if (!('wakeLock' in navigator)) msg = '이 브라우저는 화면 켜짐 유지를 지원하지 않습니다.';
  else if (wakeLock) msg = '지금 화면을 켜 두고 있습니다.';
  else if (wakeBlocked && state.settings.keepAwake) msg = '휴대폰이 화면 켜짐 유지를 막고 있습니다. 절전 모드를 끄면 다시 됩니다.';
  el.textContent = msg;
  el.hidden = !msg;
}

/* ---------- 날씨 (시계 모드) ----------
   휴대폰 위치를 약 5km 단위로 뭉뚱그려 Open-Meteo(무료, 키 없음)에 보내고,
   받은 날씨는 이 기기에만 저장해 30분마다 새로 받는다. */

const WX_KEY = 'studytimer.weather';
const WX_FRESH = 30 * 60000;      // 이보다 오래되면 새로 받는다
const WX_RETRY = 5 * 60000;       // 실패하면 이 간격보다 자주 다시 시도하지 않는다
let wxBusy = false;
let wxLastTry = 0;
let wxError = '';                  // '' | 'denied' | 'fail' | 'nogeo'
let wxShown = '';

function wxLoad() {
  try { const w = JSON.parse(localStorage.getItem(WX_KEY)); return w && Number.isFinite(w.at) ? w : null; }
  catch { return null; }
}

// WMO 날씨 코드 → [기호, 이름]
function wxLabel(code, isDay) {
  if (code === 0) return isDay ? ['☀️', '맑음'] : ['🌙', '맑음'];
  if (code === 1 || code === 2) return isDay ? ['🌤️', '구름 조금'] : ['☁️', '구름 조금'];
  if (code === 3) return ['☁️', '흐림'];
  if (code === 45 || code === 48) return ['🌫️', '안개'];
  if (code >= 51 && code <= 57) return ['🌦️', '이슬비'];
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return ['🌧️', '비'];
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return ['🌨️', '눈'];
  if (code >= 95) return ['⛈️', '뇌우'];
  return ['🌡️', ''];
}

const wxDeg = (v) => `${Math.round(v)}°`;

async function refreshWeather(force) {
  if (wxBusy || !state.settings.weather) return;
  const cached = wxLoad();
  const now = Date.now();
  if (!force && cached && now - cached.at < WX_FRESH) return;
  if (!force && now - wxLastTry < WX_RETRY) return;
  if (!('geolocation' in navigator)) { wxError = 'nogeo'; renderWeather(); return; }
  wxBusy = true;
  wxLastTry = now;
  renderWeather();
  try {
    const pos = await new Promise((ok, fail) => navigator.geolocation.getCurrentPosition(ok, fail, {
      enableHighAccuracy: false, maximumAge: 60 * 60000, timeout: 20000,
    }));
    const round = (v) => (Math.round(v * 20) / 20).toFixed(2); // 0.05도 ≈ 5km
    const lat = round(pos.coords.latitude);
    const lon = round(pos.coords.longitude);
    const url = 'https://api.open-meteo.com/v1/forecast'
      + `?latitude=${lat}&longitude=${lon}`
      + '&current=temperature_2m,weather_code,is_day'
      + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max'
      + '&timezone=auto&forecast_days=1';
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    const w = {
      at: Date.now(),
      temp: j.current.temperature_2m,
      code: j.current.weather_code,
      isDay: j.current.is_day === 1,
      max: j.daily.temperature_2m_max[0],
      min: j.daily.temperature_2m_min[0],
      pop: j.daily.precipitation_probability_max[0],
    };
    if (![w.temp, w.code, w.max, w.min].every(Number.isFinite)) throw new Error('bad data');
    localStorage.setItem(WX_KEY, JSON.stringify(w));
    wxError = '';
  } catch (e) {
    wxError = e && e.code === 1 ? 'denied' : 'fail';
  } finally {
    wxBusy = false;
    renderWeather();
  }
}

// 시계 모드이고 날씨를 켰을 때만 한 줄로 보여 준다.
function renderWeather() {
  const el = $('#weather');
  const show = view === 'timer' && state.settings.mode === 'clock' && state.settings.weather;
  el.hidden = !show;
  if (!show) return;
  const w = wxLoad();
  let parts;
  if (wxError === 'denied' && !w) parts = ['위치 권한이 꺼져 있어 날씨를 볼 수 없습니다'];
  else if (wxError === 'nogeo' && !w) parts = ['이 기기에서는 위치를 쓸 수 없습니다'];
  else if (!w) parts = [wxBusy ? '날씨 불러오는 중…' : '날씨를 불러오지 못했습니다'];
  else {
    const [icon, name] = wxLabel(w.code, w.isDay);
    const ageMin = Math.floor((Date.now() - w.at) / 60000);
    parts = [
      h('span', { class: 'wx-icon', 'aria-hidden': 'true' }, icon),
      h('span', { class: 'wx-temp' }, wxDeg(w.temp)),
      name,
      h('span', { class: 'wx-sep' }, '·'),
      `최고 ${wxDeg(w.max)} / 최저 ${wxDeg(w.min)}`,
      Number.isFinite(w.pop) ? h('span', { class: 'wx-sep' }, '·') : null,
      Number.isFinite(w.pop) ? `비 ${Math.round(w.pop)}%` : null,
      ageMin >= 120 ? h('span', { class: 'wx-sep' }, '·') : null,
      ageMin >= 120 ? `${Math.floor(ageMin / 60)}시간 전` : null,
    ];
  }
  const key = parts.map((p) => (p && p.nodeType ? p.textContent : p)).join('|');
  if (key === wxShown && el.childNodes.length) return;
  wxShown = key;
  el.replaceChildren(...parts.filter((p) => p != null).map((p) => (p.nodeType ? p : document.createTextNode(String(p)))));
}

/* ---------- 화면 전환 ---------- */

function render() {
  applyTheme();
  todayTs = dayStartTs(Date.now());
  document.querySelectorAll('.view').forEach((v) => { v.hidden = v.id !== `view-${view}`; });
  document.querySelectorAll('.tabs button').forEach((b) => {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (view === 'timer') renderTimer();
  else if (view === 'stats') renderStats();
  else renderSettings();
  syncWakeLock(); // 모드·화면·타이머 상태가 바뀔 때마다 맞춘다
}

function init() {
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.view;
    render();
    window.scrollTo(0, 0);
  }));
  buildDial();
  buildClockface();
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', applyTheme);
  }
  document.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
    state.settings.mode = b.dataset.mode;
    commit();
  }));
  $('#skip-rest').addEventListener('click', () => { state.rest = null; commit(); });
  $('#reset-run').addEventListener('click', restartRun);
  $('#add-subject').addEventListener('click', () => openSubject(null));
  $('#week-prev').addEventListener('click', () => { statsDay = addDays(statsDay, -7); renderStats(); });
  $('#week-next').addEventListener('click', () => {
    statsDay = Math.min(addDays(statsDay, 7), dayStartTs(Date.now()));
    renderStats();
  });

  bindSettings();
  bindDialogs();
  render();
  syncWakeLock();

  setInterval(tick, 500);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { tick(); syncWakeLock(); }
  });
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    state = load();
    todayDone = null;
    render();
  });

  // 홈 화면 설치
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvt = e;
    $('#install-row').hidden = false;
  });
  $('#install').addEventListener('click', async () => {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice.catch(() => null);
    installEvt = null;
    $('#install-row').hidden = true;
  });
  window.addEventListener('appinstalled', () => { $('#install-row').hidden = true; });

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

init();
})();
