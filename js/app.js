// Tune Up beta — boot: decide which screen the person lands on.
import { loadVideos } from './videos.js';
import { setLang, LANG, t } from './i18n.js';
import { root, go, back, NAV, setTabs, toast, A, rerender, refreshBadges } from './ui.js';
import * as db from './db.js';
import { S, readInviteFromUrl, clearInvite, forgetInvite, readSignup, clearSignup } from './state.js';
import { onSignedIn } from './auth.js';
import { onOnboarded, prefillTrainee, restoredDraft, dropDraft, resumeSignup } from './onboard.js';
import { traineeTabs, loadTrainee } from './trainee.js';
import { COACH_TABS, loadCoach } from './coach.js';
import { ADMIN_TABS, loadAdmin } from './admin.js';
// a coach on the admin list switches between the two sides from More / Overview
A.switchAdmin = async () => { try { await loadAdmin(); setTabs(ADMIN_TABS); root('aover'); } catch (e) { toast(t('Could not load — try again'), 'err'); } };
A.switchCoach = async () => { try { await loadCoach(); setTabs(COACH_TABS); root('ctoday'); } catch (e) { toast(t('Could not load — try again'), 'err'); } };
import { loadUnread, track } from './chat.js';
import './calendar.js';
import './tune.js';
import './food.js';
import './habits.js';
import { initPush, routePending } from './push.js';
import './guide.js';
import './plans.js';
import './solo.js';
import './match.js';
import './requests.js';
import { readPayReturn, checkPendingPayment } from './billing.js';
import { isNative, onResume, onBrowserClosed, onBackButton, exitApp } from './native.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function afterSignIn() {
  if (!S.session) { setTabs([]); root('welcome'); return; }
  const uid = S.session.user.id;
  S.me = await db.loadProfile(uid);
  if (!S.me) { await sleep(900); S.me = await db.loadProfile(uid); }        // the profile row is created by a database trigger a moment after sign-up
  if (!S.me) { toast(t('Profile not ready — try again'), 'err'); setTabs([]); root('welcome'); return; }
  if (S.me.lang && S.me.lang !== LANG.cur && !S.me.consent_at) setLang(S.me.lang);
  setTabs([]);
  if (S.me.deactivated_at) { root('paused'); return; }
  if (!S.me.consent_at) { root('consent'); return; }
  // pending invite?
  if (S.invite) {
    if (S.invite.kind === 'coach' && !S.me.role && S.invite.info && S.invite.info.valid) { S.draft = restoredDraft({ name: S.me.name || '' }); resumeSignup('coach'); return; }
    if (S.invite.kind === 'client' && (!S.me.role || S.me.role === 'trainee') && S.invite.info && S.invite.info.valid) {
      let paired = false;
      if (S.me.role === 'trainee') { try { const p = await db.myCoachPair(uid); paired = !!(p && p.status === 'active'); } catch (e) {} }
      if (!paired) { S.draft = S.me.role ? { name: S.me.name || '' } : restoredDraft({ name: S.me.name || '' }); await prefillTrainee(); resumeSignup('trainee'); return; }
      toast(t('You already have a coach'), 'err');
    }
    clearInvite();
  }
  if (!S.me.role) {
    // public sign-up: the role chosen on the welcome screen leads straight into its steps; otherwise pick one
    // 15 Dec QA: coming back mid sign-up (app closed) goes straight back to the step the person was on, answers kept
    const dr = restoredDraft({ name: S.me.name || '' }); const role = (S.signup && S.signup.role) || dr._role;
    if (role === 'coach' || role === 'trainee') { S.draft = (!dr._role || dr._role === role) ? dr : { name: S.me.name || '' }; resumeSignup(role); return; }
    root('pickRole'); return;
  }
  clearSignup(); dropDraft();
  if (S.me.role === 'coach') S.me.isAdmin = await db.myIsAdmin();   // the partner: a coach who is also on the admin list
  await home();
}

async function home() {
  try {
    if (S.me.role === 'trainee') { await loadTrainee(); await loadVideos(); setTabs(traineeTabs()); root('home'); }
    else if (S.me.role === 'coach') { await loadCoach(); await loadVideos(); setTabs(COACH_TABS); root('ctoday'); }
    else if (S.me.role === 'admin') { await loadAdmin(); await loadVideos(); setTabs(ADMIN_TABS); root('aover'); }
    track('open');
    await initPush(); rerender(); routePending();
    if (S.payReturn && S.me.role === 'trainee') go('payReturn', { payment: S.payReturn });   // the push card/row depend on what the phone says
  } catch (e) { console.error(e); toast(t('Could not load your data — pull to refresh or sign in again'), 'err'); setTabs([]); root('noinvite'); }
}
onSignedIn(afterSignIn);
setInterval(async () => { if (!S.me || !S.me.role || S.me.role === 'admin') return; const before = S.unread; await loadUnread(); if (S.unread !== before) refreshBadges(); }, 60000);   // badges only — a full redraw here used to wipe what was being typed
// D1 (Zuka, 16 Nov): someone who signs up to find a coach gets the Tune program straight away (free start: logging, Tune,
// targets, a plan made for them); the coach's content replaces it once they choose a plan
async function autoStartProgram() {
  try {
    if (!S.pair || S.pair.kind !== 'solo' || S.pair.program_id) return;
    const solo = await import('./solo.js'); await solo.loadSolo(); const pg = solo.pickProgram(S.traineeProfile); if (!pg) return;
    await solo.startProgram(pg); await loadTrainee();
  } catch (e) { console.warn('autostart', e); }
}
onOnboarded(async () => { S.me = await db.loadProfile(S.session.user.id); await home(); const m = S.afterSignup; S.afterSignup = null; if (m === 'coach' && S.me.role === 'trainee') { await autoStartProgram(); A.go('findCoach'); } else if (m && S.me.role === 'trainee' && S.pair && S.pair.kind === 'solo' && !S.pair.program_id) A.go('program'); });

async function boot() {
  document.documentElement.setAttribute('lang', LANG.cur);
  if (!db.configured) { root('setup'); return; }
  readInviteFromUrl(); readSignup(); readPayReturn();
  if (S.invite && !S.invite.info) { try { S.invite.info = await db.inviteInfo(S.invite.code); } catch (e) { S.invite.info = { kind: 'none', valid: false }; } }
  if (S.invite && S.invite.info && !S.invite.info.valid) forgetInvite();   // shown once on the welcome screen, then dropped
  S.session = await db.getSession();
  db.onAuthChange((ev, session) => { if (ev === 'SIGNED_OUT') { S.session = null; } else if (session) { S.session = session; } });
  await afterSignIn();
}
boot();
// store app: after the bank's page or the background, check an open checkout; Android back button = back a screen
if (isNative) {
  onResume(() => { if (S.me) checkPendingPayment(); });
  onBrowserClosed(() => { if (S.me) checkPendingPayment(); });
  onBackButton(() => { const sh = document.querySelector('.sheet'); if (sh && A.closeSheet) { A.closeSheet(); return; } if (NAV.stack.length > 1) back(); else exitApp(); });
}

// Phone keyboard: iPhone does not shrink the page when the keyboard opens — it slides the whole view up and sometimes
// leaves it there after the keyboard closes. Size and place the app to the part of the screen that is really visible
// (CSS variables --vvh / --vvtop, used in the phone layout). Not while zoomed in with two fingers.
// 15 Dec QA (iPhone): typing made the screen shake (the size followed every frame of the keyboard's slide and iPhone's own
// scrolling), and the keyboard bar covered the field being typed in. Now the app waits until the keyboard has settled,
// takes the view back to the top (the app scrolls inside itself), sizes itself once, and then scrolls the field being
// typed in to the middle of what is visible.
(function fitViewport() {
  const vv = window.visualViewport; if (!vv) return; const r = document.documentElement.style; let tm = 0, last = '';
  const typing = () => { const a = document.activeElement; return a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest && a.closest('#app') ? a : null; };
  // the nearest box that scrolls; the field is kept clear of the screen's edges and of any sticky bar of its sheet
  const scroller = (el) => { for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) { const o = getComputedStyle(n).overflowY; if ((o === 'auto' || o === 'scroll') && n.scrollHeight > n.clientHeight + 1) return n; } return null; };
  const show = (el) => {
    if (!el || !el.isConnected) return; const b = el.getBoundingClientRect(); const top = 56; let bottom = vv.height - 16;
    const sh = el.closest('.sheet'); if (sh) sh.querySelectorAll('.sheet-foot,.sug-foot').forEach(f => { if (!f.contains(el) && getComputedStyle(f).position === 'sticky') bottom = Math.min(bottom, f.getBoundingClientRect().top - 10); });
    if (b.top >= top && b.bottom <= bottom) return;
    const sc = scroller(el); const dy = b.bottom > bottom ? Math.min(b.bottom - bottom + 8, b.top - top) : b.top - top - 8;
    if (sc) { try { sc.scrollBy({ top: dy, behavior: 'smooth' }); } catch (e) { sc.scrollTop += dy; } } else { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { el.scrollIntoView(); } }
  };
  const settle = () => {
    if (Math.abs(vv.scale - 1) > 0.01) { r.removeProperty('--vvh'); r.removeProperty('--vvtop'); last = ''; return; }
    if (window.scrollY || vv.offsetTop) { try { window.scrollTo(0, 0); } catch (e) {} }
    requestAnimationFrame(() => {
      const h = Math.round(vv.height) + 'px', top = Math.round(Math.max(0, vv.offsetTop)) + 'px';
      if (h + top !== last) { r.setProperty('--vvh', h); r.setProperty('--vvtop', top); last = h + top; }
      document.documentElement.classList.toggle('kb', vv.height < window.innerHeight - 120);   // the phone keyboard is open
      const a = typing(); if (a) requestAnimationFrame(() => show(a));
    });
  };
  const later = () => { clearTimeout(tm); tm = setTimeout(settle, 140); };
  vv.addEventListener('resize', later); vv.addEventListener('scroll', later);
  // 15 Dec QA recheck (iPhone): the field still reached its place in jumps — iPhone first slid the whole page up by
  // itself, then the app moved it back. On iPhone a tap on a text field now focuses it without that slide, and the app
  // alone scrolls the field into view, smoothly. A finger that moved (scrolling) is not a tap.
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) {
    let sx = 0, sy = 0, st = 0;
    document.addEventListener('touchstart', (e) => { const p = e.touches && e.touches[0]; if (p) { sx = p.clientX; sy = p.clientY; st = Date.now(); } }, { passive: true });
    document.addEventListener('touchend', (e) => {
      const el = e.target && e.target.closest ? e.target.closest('input,textarea') : null;
      if (!el || el === document.activeElement || el.disabled || el.readOnly || !el.closest('#app')) return;
      if (/^(checkbox|radio|file|range|color|date|time|datetime-local|month|week|submit|button)$/i.test(el.type || '')) return;
      const p = e.changedTouches && e.changedTouches[0]; if (!p || Math.abs(p.clientX - sx) > 10 || Math.abs(p.clientY - sy) > 10 || Date.now() - st > 800) return;
      e.preventDefault();
      try { el.focus({ preventScroll: true }); } catch (x) { el.focus(); }
      try { const n = (el.value || '').length; el.setSelectionRange(n, n); } catch (x) {}   // e-mail / number fields have no caret position
    }, { passive: false });
  }
  document.addEventListener('focusin', (e) => { const el = e.target; if (el && /^(INPUT|TEXTAREA)$/.test(el.tagName)) setTimeout(() => { if (document.activeElement === el) show(el); }, 420); });
  settle();
})();
