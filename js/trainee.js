// Tune Up beta — trainee screens: Today (workout + log), Plan, Coach, More. Logging itself lives in log.js.
import { t, esc, opt, OPTS, fmtDate, firstName, unit, dayName, weekdayOf, isoDate, exName, exMuscle, weekOf, LANG, repsTxt, loadTxt } from './i18n.js';
import { SCREENS, A, I, go, back, root, rerender, toast, sheet, closeSheet, avatar, empty, langToggle, setTabs, bell, field, val, busy } from './ui.js';
import * as db from './db.js';
import { S, coachPair, isSolo } from './state.js';
import { loadSolo, programCard, weeklyCard, findCoachCard, soloMoreRows, programLine, planNote, readaptAfterAnswers } from './solo.js';
import { loadMatch, requestCard } from './match.js';
import { planBlock } from './requests.js';
import { DISTRICTS } from './onboard.js';
const distLabel = d => { const k = String(d || '').toLowerCase().trim(); const key = Object.keys(DISTRICTS).find(x => x === k || DISTRICTS[x].toLowerCase() === k); return key ? t(DISTRICTS[key]) : (d || ''); };   // stored as a key ("vake"); shown as the name
import { howUrl } from './exlib.js';
import { howBtn } from './videos.js';
import { resolveUrls } from './attach.js';
import { foodCard, dayTiles, checkinCard } from './log.js';
import { pushCard, pushRow } from './push.js';
import { guideCard, guideRow } from './guide.js';
import { loadUnread, loadChatIndex } from './chat.js';
import { tuneButton } from './tune.js';
import { loadHistory, streakChip, recapCard, nudgeRow } from './habits.js';
import { tickNow } from './motion.js';
import { loadBilling, billingCard, billingRow, plusLocked, plusLockCard } from './billing.js';

const ALL_TABS = [{ id: 'home', label: 'Today', ico: 'home' }, { id: 'plan', label: 'Plan', ico: 'plan' }, { id: 'chat', label: 'Chat', ico: 'chat' }, { id: 'sessions', label: 'Sessions', ico: 'cal' }, { id: 'more', label: 'More', ico: 'gear' }];
// Solo without a coach in sight: no Chat tab (Tune is the chat); Sessions stays and explains itself
export const TRAINEE_TABS = ALL_TABS;
export function traineeTabs() { return coachPair() ? ALL_TABS : ALL_TABS.filter(x => x.id !== 'chat'); }

export async function loadTrainee() {
  const pairs = await db.myPairs(S.me.id) || []; S.pairs = pairs;
  S.pair = pairs.find(p => p.status === 'active') || pairs.find(p => p.status === 'ended') || null;   // the one that carries plan, targets, logs (coach or solo)
  S.trial = pairs.find(p => p.status === 'trial') || null;
  if (S.trial) { try { const ses = await db.sessionsFor([S.trial.id]); S.trial.trialSession = ses.find(x => x.id === S.trial.trial_session_id) || ses.find(x => x.status === 'planned') || null; } catch (e) { S.trial.trialSession = null; } }
  S.traineeProfile = await db.myTraineeProfile(S.me.id);
  try { await loadBilling(); } catch (e) { S.payOn = false; }
  S.today = { day: isoDate(), logs: [] };
  if (isSolo()) { try { await loadSolo(); } catch (e) { console.warn('solo', e); } if (!S.trial) loadMatch().then(() => rerender()).catch(() => {}); }
  setTabs(traineeTabs());
  if (S.pair && S.pair.status === 'active') {
    const [items, targets, goals, logs] = await Promise.all([db.planItems(S.pair.id), db.getTargets(S.pair.id), db.listGoals(S.pair.id), db.logsForDay(S.me.id, S.today.day)]);
    S.plan = { pairId: S.pair.id, items, targets, goals }; S.today.logs = logs; resolveUrls(logs).then(ok => { if (ok) rerender(); }).catch(() => {}); S.hist35 = null; loadHistory().then(() => rerender()).catch(() => {});
  } else S.plan = null;
  S.cal = null; S.chat = null; S.notifs = null; await Promise.all([loadUnread(), loadChatIndex().catch(() => {})]);
}
function itemsFor(day) { return (S.plan ? S.plan.items : []).filter(i => i.day === day); }
// 15 Dec QA (iPhone): quick ticks made the screen shake and lag — every tick waited for the server, then redrew the whole
// screen from data that did not have the other ticks yet (they flickered off and on). Ticks in flight are kept here, the
// counter updates in place, and the screen is redrawn once, after the last save.
const PENDING = {};
function doneSet() { const s = new Set((S.today.logs || []).filter(l => l.kind === 'exercise').map(l => l.ref)); Object.keys(PENDING).forEach(id => { if (PENDING[id]) s.add(id); else s.delete(id); }); return s; }
function itemLine(i) { return [i.sets + ' × ' + repsTxt(i.reps), loadTxt(i.load)].filter(Boolean).join(' · '); }
function videoBtn(x) { return x && x.video_url ? '<a class="btn xs sec" href="' + esc(x.video_url) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">' + I.video + ' ' + t('Video') + '</a>' : ''; }
function videoDot(x) { return howBtn(x); }   // 24 Nov: the in-app video when there is one (videos.js), else the How-to link
function trkRow(i, done, tickable) {
  return '<div class="trow' + (done ? ' done' : '') + '"' + (tickable ? ' data-id="' + esc(i.id) + '"' : '') + (tickable ? ' role="button" tabindex="0" onclick="A.tick(\'' + i.id + '\')" onkeydown="if(event.key===\'Enter\')this.click()"' : '') + '>' +
    (tickable ? '<span class="check ' + (done ? 'on' : '') + '">' + (done ? I.check : '') + '</span>' : '') +
    '<div class="grow"><div class="t">' + esc(exName(i.exercise)) + '</div>' + (i.note || i.load ? '<div class="s">' + esc([loadTxt(i.load), planNote(i.note)].filter(Boolean).join(' · ')) + '</div>' : '') + '</div><span class="reps">' + esc(i.sets + ' × ' + repsTxt(i.reps)) + '</span>' + videoDot(i.exercise) + '</div>';
}
function workoutCard() {
  const items = itemsFor(weekdayOf()); const done = doneSet();
  if (!items.length) return '<div class="card"><div class="h3">' + t('Rest day') + '</div><div class="mute">' + t('Nothing planned for today — recover well.') + '</div></div>';
  const n = items.filter(i => done.has(i.id)).length;
  return '<div class="card" data-ev="wdone" data-v="' + (n === items.length ? 1 : 0) + '"><div class="row between"><div class="h3">' + t('Today\'s workout') + '</div><span class="mute small">' + t('{n} of {m}', { n, m: items.length }) + '</span></div>' +
    '<div class="tlist">' + items.map(i => trkRow(i, done.has(i.id), true)).join('') + '</div>' +
    (n === items.length ? '<div class="donebar">' + I.check + ' ' + t('Workout done — nice work!') + '</div>' : '') + '</div>';
}
function goalsCard() {
  const gs = (S.plan && S.plan.goals) || []; if (!gs.length) return '';
  const cols = ['--c-carbs', '--c-water', '--c-kcal', '--c-protein'];
  return '<div class="card"><div class="eyebrow">' + (isSolo() ? t('Your goals') : t('Goals from {name}', { name: firstName(((S.pair || {}).coach || {}).name) })) + '</div>' + gs.map((g, i) => '<div class="goal' + (g.done ? ' done' : '') + '"><span class="gdot" style="background:var(' + (g.done ? '--c-water' : cols[i % cols.length]) + ')"></span><span class="grow">' + esc(g.text) + '</span>' + (g.done ? '<span class="tag ok">' + t('done') + '</span>' : '') + '</div>').join('') + '</div>';
}
let ticking = 0;
function syncWorkoutCount() {
  const c = document.querySelector('[data-ev="wdone"] .row .mute.small'); if (!c) return;
  const items = itemsFor(weekdayOf()); const done = doneSet(); c.textContent = t('{n} of {m}', { n: items.filter(i => done.has(i.id)).length, m: items.length });
}
A.tick = async (id) => {
  const now = !doneSet().has(id); PENDING[id] = now; tickNow(id, now); syncWorkoutCount(); ticking++;
  try { await db.setExerciseDone(S.me.id, S.today.day, id, now); }
  catch (e) { delete PENDING[id]; tickNow(id, !now); syncWorkoutCount(); toast(t('Could not save — try again'), 'err'); }
  if (--ticking) return;                                   // more ticks on the way: one redraw after the last one
  try { S.today.logs = await db.logsForDay(S.me.id, S.today.day); } catch (e) {}
  if (ticking) return;
  Object.keys(PENDING).forEach(k => delete PENDING[k]); rerender();
};

function coachCard() {
  const p = S.pair; if (!p || p.status !== 'active' || p.kind !== 'coach') return '';
  const c = p.coach || {}; const cp = (c.coach_profiles && (Array.isArray(c.coach_profiles) ? c.coach_profiles[0] : c.coach_profiles)) || {};
  return '<div class="card tap" onclick="A.go(\'coach\')"><div class="row">' + avatar(c.name, c.id) + '<div class="grow"><div class="eyebrow">' + t('Your coach') + '</div><div class="h3">' + esc(c.name) + '</div><div class="mute">' + esc([cp.gym, distLabel(cp.district)].filter((x, i, a) => x && !(i === 1 && (a[0] || '').toLowerCase().includes(String(x).toLowerCase()))).join(' · ') || (cp.online ? t('Online') : '')) + '</div></div>' + I.chev + '</div></div>';
}

function greeting() { const h = new Date().getHours(); return h < 5 ? 'Good evening, {name}' : h < 12 ? 'Good morning, {name}' : h < 18 ? 'Good afternoon, {name}' : 'Good evening, {name}'; }
SCREENS.home = () => {
  const p = S.pair; const active = p && p.status === 'active'; const solo = isSolo();
  const head = '<div class="tophead"><div class="grow"><div class="eyebrow">' + fmtDate(Date.now(), 'full') + '</div><div class="h1">' + t(greeting(), { name: firstName(S.me.name) }) + '</div></div>' + (active ? tuneButton() : '') + bell() + '</div>';
  const noPlan = solo ? programCard() : coachCard() + '<div class="card soft"><div class="h3">' + t('You are paired with {name}', { name: firstName((p && p.coach || {}).name) }) + '</div><div class="mute">' + t('Your weekly plan will appear here as soon as your coach sets it up. You can already log your day below.') + '</div></div>';
  const body = head + requestCard() + billingCard() + (active ? (guideCard() || pushCard()) : '') +
    // Tune Up Plus (hidden unless payments are on for this account): after the free trial the program pauses — the card on top says why
    (active ? (solo && !plusLocked() ? weeklyCard() : '') + foodCard(streakChip()) + dayTiles() + (solo && plusLocked() ? '' : S.plan && S.plan.items.length ? workoutCard() : noPlan) + checkinCard() + goalsCard() + (solo ? findCoachCard() : '')
      : '<div class="card amber"><div class="h3">' + (p ? (p.coach && p.coach.name ? t('Your coaching with {name} has ended', { name: firstName(p.coach.name) }) : t('Your coaching has ended')) : t('No coach yet')) + '</div>' + (p && p.end_note ? '<div style="margin:6px 0">' + t('Note from your coach') + ': ' + esc(p.end_note) + '</div>' : '') + '<div class="mute">' + t('Start a free program with Tune, or find a new coach.') + '</div><div class="btn-row"><button class="btn sm" onclick="A.restartSolo()">' + t('Start with Tune') + '</button><button class="btn sm sec" onclick="A.go(\'findCoach\')">' + t('Find a coach') + '</button></div></div>');
  return { title: '', header: false, body };
};

A.planDay = (d) => { S.planDay = d; rerender(); };
A.tickAll = async () => {
  // 17 Dec QA: "Tick all done" waited for every save one after another before anything showed. Now every row ticks at
  // once, the saves go together, and the screen is redrawn once at the end (same rules as single ticks).
  const done = doneSet(); const todo = itemsFor(weekdayOf()).filter(i => !done.has(i.id)); if (!todo.length) return;
  todo.forEach(i => { PENDING[i.id] = true; tickNow(i.id, true); }); syncWorkoutCount(); rerender(); ticking++;
  let ok = true;
  try { await Promise.all(todo.map(i => db.setExerciseDone(S.me.id, S.today.day, i.id, true))); }
  catch (e) { ok = false; todo.forEach(i => { delete PENDING[i.id]; }); toast(t('Could not save — try again'), 'err'); }
  if (--ticking) return;
  try { S.today.logs = await db.logsForDay(S.me.id, S.today.day); } catch (e) {}
  if (ticking) return;
  Object.keys(PENDING).forEach(k => delete PENDING[k]); rerender(); if (ok) toast(t('Workout done — nice work!'));
};
SCREENS.plan = () => {
  if (isSolo() && plusLocked()) return { title: t('Plan'), body: plusLockCard('program') };   // Tune Up Plus, after the free trial (hidden unless payments are on)
  if (!S.plan) return { title: t('Plan'), body: empty('plan', t('No plan yet')) };
  if (!(S.plan.items || []).length) {
    if (isSolo()) return { title: t('Weekly plan'), sub: t('Your program fills this in'), body: (programCard() || empty('plan', t('No programs are published yet — check back soon, or find a coach.'))) + goalsCard() };   // Solo without a started program
    return { title: t('Weekly plan'), sub: t('Your coach has not set up your plan yet'), body: empty('plan', t('Your weekly plan will appear here as soon as your coach sets it up.')) + goalsCard() };
  }
  const td = weekdayOf(); const sel = S.planDay || td; const days = weekOf(S.today.day); const done = doneSet();
  const hist = S.hist35 || [];
  const dayDone = (d) => { const its = itemsFor(d); if (!its.length) return false; const iso = days[d - 1]; const L = iso === S.today.day ? (S.today.logs || []) : hist.filter(l => l.day === iso); const refs = new Set(L.filter(l => l.kind === 'exercise').map(l => l.ref)); return its.every(i => refs.has(i.id)); };
  const strip = '<div class="wstrip">' + [1, 2, 3, 4, 5, 6, 7].map(d => { const its = itemsFor(d).length; const cls = (d === sel ? ' sel' : '') + (d === td ? ' today' : '') + (!its ? ' rest' : ''); return '<button class="wd' + cls + '" onclick="A.planDay(' + d + ')" aria-pressed="' + (d === sel) + '"><span>' + esc(dayName(d, true)) + '</span><b>' + Number(days[d - 1].slice(8)) + '</b><i class="' + (its ? (dayDone(d) ? 'ok' : 'on') : '') + '"></i></button>'; }).join('') + '</div>';
  const items = itemsFor(sel); const isToday = sel === td; const n = items.filter(i => done.has(i.id)).length;
  const dayCard = !items.length ? '<div class="card"><div class="h3">' + esc(dayName(sel)) + (isToday ? ' · ' + t('today') : '') + '</div><div class="mute">' + t('Rest day') + ' — ' + t('Nothing planned for today — recover well.') + '</div></div>'
    : '<div class="card"' + (isToday ? ' data-ev="wdone" data-v="' + (n === items.length ? 1 : 0) + '"' : '') + '><div class="row between"><div class="h2">' + esc(dayName(sel)) + (isToday ? ' · ' + t('today') : '') + '</div><span class="mute small">' + (isToday ? t('{n} of {m}', { n, m: items.length }) : items.length + ' ' + (items.length === 1 ? t('exercise') : t('exercises'))) + '</span></div>' +
      '<div class="tlist">' + items.map(i => trkRow(i, isToday && done.has(i.id), isToday)).join('') + '</div>' +
      (isToday && n < items.length ? '<button class="btn" onclick="A.tickAll()">' + t('Tick all done') + '</button>' : isToday ? '<div class="donebar">' + I.check + ' ' + t('Workout done — nice work!') + '</div>' : '') + '</div>';
  const trained = [1, 2, 3, 4, 5, 6, 7].filter(d => itemsFor(d).length); const doneDays = trained.filter(d => d <= td && dayDone(d)).length;
  let nd = 0; for (let k = 1; k <= 7 && !nd; k++) { const d = ((sel - 1 + k) % 7) + 1; if (itemsFor(d).length) nd = d; }
  const next = nd && nd !== sel ? '<div class="card"><div class="row between"><span class="eyebrow">' + t('Up next') + ' · ' + esc(dayName(nd)) + '</span><span class="link small" onclick="A.planDay(' + nd + ')">' + t('Open') + ' ›</span></div>' + itemsFor(nd).map(i => '<div class="goal"><span class="gdot" style="background:var(--a-line)"></span><span class="grow">' + esc(exName(i.exercise)) + '</span><span class="mute small">' + esc(i.sets + ' × ' + repsTxt(i.reps)) + '</span></div>').join('') + '</div>' : '';
  return { title: t('Weekly plan'), sub: t('This week · {n} of {m} done', { n: doneDays, m: trained.length }), body: strip + dayCard + next + goalsCard(), after: () => { if (!S.hist35) loadHistory().then(() => rerender()).catch(() => {}); } };
};

// a trainee whose last pair ended with no active one (old data): a new solo pair through the sign-up function
A.restartSolo = async () => { busy(true); try { const tp = S.traineeProfile || {}; await db.signupTrainee(S.me.name, LANG.cur, Object.assign({}, tp, { days: tp.days || [], time_of_day: tp.time_of_day || [] }), 'solo'); await loadTrainee(); root('home'); go('program'); } catch (e) { busy(false); toast(t('Could not start — try again'), 'err'); } };
SCREENS.coach = () => {
  const p = coachPair(); if (!p) return { title: t('Coach'), body: empty('users', t('No coach yet')) + (isSolo() ? '<button class="btn" onclick="A.go(\'findCoach\')">' + t('Find a coach') + '</button>' : '') };
  const c = p.coach || {}; const cp = (c.coach_profiles && (Array.isArray(c.coach_profiles) ? c.coach_profiles[0] : c.coach_profiles)) || {};
  const fmt = cp.inperson && cp.online ? t('In person or online') : cp.online ? t('Online') : t('In person');
  return { title: t('Your coach'), body:
    '<div class="card"><div class="row">' + avatar(c.name, c.id, 'lg') + '<div class="grow"><div class="h2">' + esc(c.name) + '</div><div class="mute">' + esc(fmt) + '</div></div></div>' +
    (cp.pitch ? '<p class="lead">' + esc(cp.pitch) + '</p>' : '') +
    (cp.specialties && cp.specialties.length ? '<div class="chips">' + cp.specialties.map(s => '<span class="chip sm soft">' + esc(opt('specialty', s)) + '</span>').join('') + '</div>' : '') +
    (cp.gym || cp.district ? '<div class="mute">' + I.pin + ' ' + esc([cp.gym, distLabel(cp.district)].filter((x, i, a) => x && a.indexOf(x) === i && !(i === 1 && (a[0] || '').toLowerCase().includes(x.toLowerCase()))).join(', ')) + '</div>' : '') +
    (cp.availability_text ? '<div class="mute">' + I.cal + ' ' + esc(cp.availability_text) + '</div>' : '') +
    '</div>' +
    (p.status === 'trial' ? '<div class="card amber"><div class="h3">' + t('Free trial') + '</div><div class="s" style="color:var(--a-ink2)">' + t('You two are getting to know each other. After the trial you both confirm, then you choose a plan.') + '</div></div>' : planBlock(p)) +
    '<div class="card flat mute small">' + (p.status === 'trial' ? t('Accepted your request {date}', { date: fmtDate(p.started_at, 'dm') }) : t('Together since {date}', { date: fmtDate(p.started_at, 'dm') })) + ' · ' + esc(opt('format', p.format)) + '</div>' +
    (p.status === 'active' ? '<button class="btn sec" onclick="A.endCoachingAsk()">' + t('End coaching') + '</button>' : '') };
};

function dotted(html, c) { return html.split('<div class="lrow"').join('<div class="lrow" style="--dot:var(' + c + ')"'); }
SCREENS.more = () => {
  const cpair = coachPair(); const c = (cpair || {}).coach; const active = S.pair && S.pair.status === 'active'; const email = (S.session.user && S.session.user.email) || '';
  const head = '<div class="tophead">' + avatar(S.me.name, S.me.id, 'lg') + '<div class="grow" style="min-width:0"><div class="h1 sm">' + esc(S.me.name) + '</div><div class="eyebrow">' + esc(cpair && cpair.status === 'active' && c ? t('Coached by {name} since {date}', { name: firstName(c.name), date: fmtDate(cpair.started_at, 'dm') }) : isSolo() ? (programLine() || t('Training with Tune')) : email) + '</div></div></div>';
  const row = (c2, on, title, sub) => '<div class="lrow" style="--dot:var(' + c2 + ');cursor:pointer" onclick="' + on + '"><div class="grow"><div class="t">' + title + '</div>' + (sub ? '<div class="s">' + sub + '</div>' : '') + '</div>' + I.chev + '</div>';
  const you = row('--c-carbs', "A.go('myProfile')", t('My answers'), t('Weight, goal, injuries, diet')) + (cpair ? row('--c-water', "A.go('coach')", cpair.status === 'trial' ? t('Your coach (trial)') : t('Your coach'), esc((c || {}).name || t('No coach yet'))) : '') + soloMoreRows(row) + row('--c-tune', "A.go('tune')", t('Ask Tune'), t('Your assistant')) + (active ? dotted(nudgeRow(), '--c-kcal') : '') + billingRow(row);
  const app = '<div class="lrow" style="--dot:var(--c-kcal)"><div class="grow"><div class="t">' + t('Language') + '</div></div>' + langToggle('setLangSave') + '</div>' + dotted(pushRow(), '--c-tune') + dotted(guideRow(), '--a-mute') + row('--a-mute', 'A.feedbackSheet()', t('Send feedback'), t('What is confusing, missing or great?'));
  return { title: '', header: false, body: head +
    '<div class="eyebrow grp">' + t('You') + '</div><div class="card menu">' + you + '</div>' +
    '<div class="eyebrow grp">' + t('App') + '</div><div class="card menu">' + app + '</div>' +
    '<div class="card menu plain">' + ((window.TUNE_CFG || {}).legalLinks ? '<div class="lrow" style="cursor:pointer" onclick="A.legal(\'privacy\')"><div class="grow"><div class="t">' + t('Privacy, terms & refunds') + '</div></div>' + I.chev + '</div>' : '') +
    '<div class="lrow" style="cursor:pointer" onclick="A.signOut()"><div class="grow"><div class="t">' + t('Sign out') + '</div></div>' + I.logout + '</div>' +
    '<div class="lrow" style="cursor:pointer" onclick="A.deleteAccountAsk()"><div class="grow"><div class="t" style="color:var(--a-red)">' + t('Delete account') + '</div><div class="s">' + t('Removes all your data') + '</div></div></div></div>' +
    '<div class="mute small" style="text-align:center">Tune Up</div>' };
};

A.setLangSave = async (l) => { A.lang(l); try { await db.updateProfile(S.me.id, { lang: l }); S.me.lang = l; } catch (e) {} };

SCREENS.myProfile = () => {
  const tp = S.traineeProfile || {};
  const rows = [[t('Sex'), tp.sex === 'f' ? t('Female') : tp.sex === 'm' ? t('Male') : '—'], [t('Age'), tp.age || '—'], [t('Weight'), tp.weight_kg ? tp.weight_kg + ' ' + unit('kg') : '—'], [t('Height'), tp.height_cm ? tp.height_cm + ' ' + unit('cm') : '—'], [t('Experience'), opt('experience', tp.experience)], [t('Main goal'), opt('goal', tp.goal)], [t('Anything specific?'), tp.goal_detail || '—'], [t('Injuries or limits'), tp.injuries || '—'], [t('Diet'), tp.diet || '—'], [t('Eating style'), opt('eating_style', tp.eating_style || '')], [t('Allergies or foods I avoid'), tp.allergies || '—'],
    [t('Days you can train'), (tp.days || []).length ? tp.days.map(d => dayName(d, true)).join(' · ') : '—'], [t('Time of day'), (tp.time_of_day || []).length ? tp.time_of_day.map(x => t({ morning: 'Morning', day: 'Daytime', evening: 'Evening' }[x] || x)).join(' · ') : '—'], [t('Where you train'), tp.place === 'home' ? t('Home') : t('Gym')], [t('With a coach'), opt('format', tp.format)], [t('District'), DISTRICTS[tp.district] ? t(DISTRICTS[tp.district]) : (tp.district || '—')], [t('Budget per month'), tp.budget_max ? (tp.budget_min ? tp.budget_min + '–' : '') + tp.budget_max + ' ₾' : '—'], [t('Coach gender'), tp.coach_gender === 'f' ? t('Woman') : tp.coach_gender === 'm' ? t('Man') : t('Any')]];
  return { title: t('My answers'), body: '<div class="card">' + rows.map(r => '<div class="lrow"><div class="grow"><div class="s">' + esc(r[0]) + '</div><div class="t">' + esc(r[1]) + '</div></div></div>').join('') + '</div>' +
    '<button class="btn sec" onclick="A.go(\'editAnswers\')">' + I.edit + ' ' + t('Edit my answers') + '</button><div class="mute small">' + (coachPair() ? t('Your coach sees the changes. Your weigh-ins update the weight here.') : t('Your program follows the changes. Your weigh-ins update the weight here.')) + '</div>' };
};

// ---- edit my answers (same fields as the sign-up form)
function sel(id, group, cur) { return '<select class="input" id="' + id + '">' + Object.keys(OPTS[group]).map(k => '<option value="' + k + '"' + (k === cur ? ' selected' : '') + '>' + esc(t(OPTS[group][k])) + '</option>').join('') + '</select>'; }
SCREENS.editAnswers = () => {
  const saved = S.traineeProfile || {}; const dv = S.draft.ea || {}; const tp = Object.assign({}, saved, { age: dv.v_ea_age != null ? dv.v_ea_age : saved.age, weight_kg: dv.v_ea_w != null ? dv.v_ea_w : saved.weight_kg, height_cm: dv.v_ea_h != null ? dv.v_ea_h : saved.height_cm, goal_detail: dv.v_ea_gd != null ? dv.v_ea_gd : saved.goal_detail, injuries: dv.v_ea_inj != null ? dv.v_ea_inj : saved.injuries, diet: dv.v_ea_diet != null ? dv.v_ea_diet : saved.diet, allergies: dv.v_ea_allergies != null ? dv.v_ea_allergies : saved.allergies, budget_min: dv.v_ea_bmin != null ? dv.v_ea_bmin : saved.budget_min, budget_max: dv.v_ea_bmax != null ? dv.v_ea_bmax : saved.budget_max, experience: dv.v_ea_exp || saved.experience, goal: dv.v_ea_goal || saved.goal, eating_style: dv.v_ea_style != null ? dv.v_ea_style : saved.eating_style, format: dv.v_ea_fmt || saved.format });
  const ed = S.draft.ea = S.draft.ea || { days: (tp.days || []).map(Number), time_of_day: (tp.time_of_day || []).slice(), place: tp.place || 'gym', sex: tp.sex || '', district: tp.district || '', coach_gender: tp.coach_gender || 'any' };
  const seg = (k, opts) => '<div class="segc">' + Object.keys(opts).map(o => '<button type="button" class="' + (ed[k] === o ? 'on' : '') + '" onclick="A.eaPick(\'' + k + '\',\'' + o + '\')">' + esc(t(opts[o])) + '</button>').join('') + '</div>';
  return { title: t('Edit my answers'), body:
    '<div class="field"><label>' + t('Sex') + '</label>' + seg('sex', { f: 'Female', m: 'Male' }) + '</div>' +
    '<div class="input-row">' + field(t('Age'), 'ea_age', tp.age || '', { type: 'number', ph: '29' }) + field(t('Weight'), 'ea_w', tp.weight_kg || '', { type: 'number', unit: unit('kg'), ph: '70', attrs: ' step="0.1"' }) + field(t('Height'), 'ea_h', tp.height_cm || '', { type: 'number', unit: unit('cm'), ph: '170' }) + '</div>' +
    '<div class="field"><label for="ea_exp">' + t('Experience') + '</label>' + sel('ea_exp', 'experience', tp.experience) + '</div>' +
    '<div class="field"><label for="ea_goal">' + t('Main goal') + '</label>' + sel('ea_goal', 'goal', tp.goal) + '</div>' +
    field(t('Anything specific?'), 'ea_gd', tp.goal_detail || '', { textarea: true }) +
    field(t('Injuries or limits'), 'ea_inj', tp.injuries || '') + field(t('Diet'), 'ea_diet', tp.diet || '') +
    '<div class="field"><label for="ea_style">' + t('Eating style') + '</label>' + sel('ea_style', 'eating_style', tp.eating_style || '') + '</div>' +
    field(t('Allergies or foods I avoid'), 'ea_allergies', tp.allergies || '', { ph: t('e.g. nuts, lactose, pork') }) + '<div class="mute small">' + t('Food suggestions and Tune respect these.') + '</div>' +
    '<div class="field"><label for="ea_fmt">' + t('With a coach') + '</label>' + sel('ea_fmt', 'format', tp.format) + '</div>' +
    '<div class="field"><label>' + t('Days you can train') + '</label><div class="wstrip">' + [1, 2, 3, 4, 5, 6, 7].map(dd => '<button type="button" class="wd ' + (ed.days.includes(dd) ? 'today' : '') + '" onclick="A.eaDay(' + dd + ')"><span>' + esc(dayName(dd, true)) + '</span></button>').join('') + '</div></div>' +
    '<div class="field"><label>' + t('Time of day') + '</label><div class="chips">' + ['morning', 'day', 'evening'].map(x => '<button type="button" class="chip ' + (ed.time_of_day.includes(x) ? 'on' : '') + '" onclick="A.eaTod(\'' + x + '\')">' + esc(t({ morning: 'Morning', day: 'Daytime', evening: 'Evening' }[x])) + '</button>').join('') + '</div></div>' +
    '<div class="field"><label>' + t('Where you train') + '</label>' + seg('place', { gym: 'Gym', home: 'Home' }) + '</div>' +
    '<div class="field"><label>' + t('District') + '</label><div class="chips">' + Object.keys(DISTRICTS).map(o => '<button type="button" class="chip ' + (ed.district === o ? 'on' : '') + '" onclick="A.eaPick(\'district\',\'' + o + '\')">' + esc(t(DISTRICTS[o])) + '</button>').join('') + '</div></div>' +
    '<div class="input-row">' + field(t('Budget from'), 'ea_bmin', tp.budget_min || '', { type: 'number', unit: '₾' }) + field(t('Budget to'), 'ea_bmax', tp.budget_max || '', { type: 'number', unit: '₾' }) + '</div>' +
    '<div class="field"><label>' + t('Coach gender') + '</label>' + seg('coach_gender', { any: 'Any', f: 'Woman', m: 'Man' }) + '</div>' +
    (isSolo() ? '<div class="s">' + t('Days, place and injuries reshape your program from next week.') + '</div>' : '') +
    '<button class="btn" onclick="A.saveAnswers()">' + t('Save') + '</button>' };
};
function eaKeep() { ['ea_age', 'ea_w', 'ea_h', 'ea_gd', 'ea_inj', 'ea_diet', 'ea_allergies', 'ea_bmin', 'ea_bmax'].forEach(id => { const el = document.getElementById(id); if (el) S.draft.ea['v_' + id] = el.value; }); ['ea_exp', 'ea_goal', 'ea_style', 'ea_fmt'].forEach(id => { const el = document.getElementById(id); if (el) S.draft.ea['v_' + id] = el.value; }); }
A.eaPick = (k, v) => { eaKeep(); S.draft.ea[k] = v; rerender(); };
A.eaDay = (dd) => { eaKeep(); const a = S.draft.ea.days; const i = a.indexOf(dd); if (i >= 0) a.splice(i, 1); else a.push(dd); rerender(); };
A.eaTod = (x) => { eaKeep(); const a = S.draft.ea.time_of_day; const i = a.indexOf(x); if (i >= 0) a.splice(i, 1); else a.push(x); rerender(); };
A.saveAnswers = async () => {
  const w = val('ea_w') ? parseFloat(val('ea_w')) : null, h = val('ea_h') ? parseInt(val('ea_h'), 10) : null;
  if (w !== null && (isNaN(w) || w < 20 || w > 400)) { toast(t('Check the number: weight in kg, 20–400.'), 'err'); return; }
  if (h !== null && (isNaN(h) || h < 100 || h > 250)) { toast(t('Check the number: height in cm, 100–250.'), 'err'); return; }
  busy(true);
  try {
    const ed = S.draft.ea || {}; const age = val('ea_age') ? parseInt(val('ea_age'), 10) : null;
    const patch = { weight_kg: w, height_cm: h, age, sex: ed.sex || '', experience: val('ea_exp'), goal: val('ea_goal'), goal_detail: val('ea_gd').slice(0, 300), injuries: val('ea_inj').slice(0, 300), diet: val('ea_diet').slice(0, 200), eating_style: val('ea_style'), allergies: val('ea_allergies').slice(0, 200), format: val('ea_fmt'),
      days: (ed.days || []).slice().sort((a, b) => a - b), time_of_day: ed.time_of_day || [], place: ed.place || 'gym', district: ed.district || '', budget_min: val('ea_bmin') ? parseInt(val('ea_bmin'), 10) : null, budget_max: val('ea_bmax') ? parseInt(val('ea_bmax'), 10) : null, coach_gender: ed.coach_gender || 'any' };
    const prevTp = Object.assign({}, S.traineeProfile); const r = await db.updateTraineeProfile(S.me.id, patch); S.traineeProfile = Object.assign({}, S.traineeProfile, patch, r || {}); S.draft.ea = null; S.match = null;
    if (await readaptAfterAnswers(prevTp)) { try { await loadTrainee(); } catch (e) {} toast(t('This week’s plan was updated to your answers')); }
    toast(t('Saved')); back();
  } catch (e) { busy(false); toast(t('Could not save — try again'), 'err'); }
};
