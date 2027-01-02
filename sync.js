// Keeps this device's copy, and syncs it with Firestore when it can.
// Every change is written to the device first. A room is "unsent" while the
// device holds anything the server's last known copy does not.
import { cleanSetup, mergeRoom, mergeCounts, packRoom, emptyRoom, readBundle, makeBundle, conflictsIn, setReg, uid, cleanHelp, cleanState, NO_STATE, countChanges, planChanges, logText, restoreEdits, publicPlan, isMarking, CAT_NAME } from './core.js';
import { firebaseConfig as realConfig } from './config.js';
import { getPlan, liveUrl, testing } from './plan.js';

const config = testing ? { apiKey: 'demo', projectId: 'demo-bdmo', appId: 'demo' } : realConfig;

const K = { setup: 'bdmo.setup', who: 'bdmo.who', unsentSetup: 'bdmo.setupUnsent', counts: 'bdmo.counts.', remote: 'bdmo.remote.', help: 'bdmo.help.', state: 'bdmo.state', assign: 'bdmo.assign', mine: 'bdmo.myrooms' };
// What this browser refused to store, because it is full or blocked. It is used from here and stored as soon as there is room.
const unsaved = new Map();
const load = (k, d) => { try { return JSON.parse(unsaved.get(k) ?? localStorage.getItem(k)) ?? d; } catch { return d; } };
const drop = (k) => { unsaved.delete(k); try { localStorage.removeItem(k); } catch { /* blocked */ } };
const storedKeys = () => { let a = []; try { a = Object.keys(localStorage); } catch { /* blocked */ } return [...new Set([...a, ...unsaved.keys()])]; };

export function createStore({ page }) {
  // The room report keeps its own copy of the plan. A change that somebody left unsent on the control room
  // page of the same phone must not hide rooms here, or send counts to an old event.
  const setupKey = page === 'control' ? K.setup : 'bdmo.setup.volunteer';
  const planUnsent = () => (page === 'control' ? load(K.unsentSetup, null) : null);
  let fb = null, db = null, auth = null, uidNow = null;
  let setup = null, countsCache = {}, remoteCache = {};
  let scope = page === 'control' ? 'all' : null; // a room id, 'all' or null
  let inRoom = null; // the room this person works in, when they use the control room for both jobs
  let stopSetup = null, stopCounts = null, pushTimer = null, pushing = false, again = false;
  let status = config ? 'connecting' : 'files';
  let problem = '', setupClash = null;
  // Who is working: a small extra that must never get in the way of the counts.
  const BEAT = 5 * 60000, BEATS_PER_HOUR = 40; // keeps 40 phones well inside the free daily limits
  let people = [], peopleState = 'off', stopPeople = null, clockGap = 0;
  let beatSent = '', beatBusy = false, beatOffUntil = 0, beatTimer = null, beats = [];
  let helpDocs = [], helpState = 'off', stopHelp = null, helpAll = page === 'control', helpBusy = false, extrasRetry = 0;
  // The superadmin's locks and message. Rules published before superadmins existed refuse this
  // document, and then everything works with the two codes alone.
  let locks = cleanState(load(K.state, null)), locksOn = 'unknown', stopLocks = null, locksRetry = 0; // unknown, on or rules
  let stopMe = null, removed = false, serverSetup = null, planRefused = false;
  // Nothing opens until the server has said once that this person is in. After that the page also works
  // offline, until the server says otherwise.
  let cleared = false, meRetry = 0, waiting = [], stopWaiting = null;
  // Who counts in which room. A volunteer changes only their own rooms, also offline, by the last list
  // this phone received. Rules published before assignments existed refuse the list, and then every room is open.
  let assigned = load(K.assign, {}), assignState = 'unknown', stopAssign = null, assignRetry = 0, volunteers = [], stopVolunteers = null;
  const myId = () => uidNow || who().uid;
  const holder = (id) => { const a = assigned.rooms?.[id]; return a?.uid ? a : null; };
  const canEdit = (id) => !config || page === 'control' || !!assigned.rules || (!!myId() && holder(id)?.uid === myId());
  const myRooms = () => Object.keys(assigned.rooms || {}).filter((id) => holder(id)?.uid === myId());
  const out = () => status === 'needcode' || status === 'waiting';
  let desk = null, stopDesk = []; // what only the superadmin page reads
  const denied = (e) => /permission-denied|unauthenticated/.test(String(e?.code || ''));
  const isFrozen = (e) => !!e && locks.frozen === e;
  const canPlan = () => who().role === 'super' || (who().role === 'control' && !locks.planLocked);
  const listeners = new Set();
  const notify = () => listeners.forEach((f) => f());
  const setStatus = (s, p = '') => {
    if (removed) { s = 'needcode'; p = 'The superadmin removed this device. Ask the superadmin to let you back in.'; }
    if ((s === 'needcode' || s === 'waiting') && load(whoKey, {}).ok) { const { ok, ...w } = load(whoKey, {}); save(whoKey, w); }
    if (s !== status || p !== problem) { status = s; problem = p; notify(); }
  };

  const save = (k, v) => {
    const text = JSON.stringify(v);
    try { localStorage.setItem(k, text); unsaved.delete(k); } catch { unsaved.set(k, text); }
  };
  function saveAgain() {
    if (!unsaved.size) return;
    for (const [k, text] of [...unsaved]) {
      const v = JSON.parse(text);
      let disk = null;
      try { disk = k.startsWith(K.counts) ? JSON.parse(localStorage.getItem(k)) : null; } catch { /* nothing readable there */ }
      save(k, disk ? mergeCounts(disk, v) : v);
    }
    notify();
  }
  // The control room and the room report each keep their own sign-in, so both can be open in one browser.
  const whoKey = page === 'control' ? 'bdmo.who.control' : K.who;
  const who = () => {
    const w = load(whoKey, {});
    return w.role && w.role !== page && !(page === 'control' && w.role === 'super') ? { name: w.name } : w;
  };
  const eventId = () => setup?.event.id;
  const counts = (e = eventId()) => (countsCache[e] ||= load(K.counts + e, {}));
  const remote = (e = eventId()) => (remoteCache[e] ||= load(K.remote + e, {}));

  function putRoom(e, id, room) {
    const disk = load(K.counts + e, {}); // another tab may have written since
    const all = { ...disk, ...counts(e) };
    for (const r of Object.keys(disk)) all[r] = mergeRoom(disk[r], counts(e)[r]);
    all[id] = mergeRoom(all[id], room);
    countsCache[e] = all;
    save(K.counts + e, all);
  }
  function putRemote(e, id, room) {
    remote(e)[id] = room;
    save(K.remote + e, remote(e));
  }
  const isUnsent = (e, id) => {
    const r = remote(e)[id];
    const m = mergeRoom(r, counts(e)[id]);
    return packRoom(m) !== packRoom(r || emptyRoom());
  };
  const unsent = (e = eventId()) => Object.keys(counts(e)).filter((id) => isUnsent(e, id));
  const known = () => !!(assigned.rooms || assigned.rules);
  const toSend = (e = eventId()) => unsent(e).filter((id) => !known() || canEdit(id));
  const allEvents = () => storedKeys().filter((k) => k.startsWith(K.counts)).map((k) => k.slice(K.counts.length));

  // ----- setup -----
  function useSetup(s) {
    const changedEvent = s.event.id !== eventId();
    setup = s;
    save(setupKey, s);
    if (changedEvent && db && uidNow) { stopMine(); listenMine(); listenCounts(); listenPeople(); listenHelp(); beat(); }
  }
  async function loadSitePlan(update) {
    return getPlan(update);
  }

  async function saveSetup(next) {
    if (who().role && !canPlan()) return;
    const base = setup?.rev || 0;
    const s = cleanSetup({ ...next, rev: base + 1, by: who().name || '', at: Date.now() });
    useSetup(s);
    if (config && !planUnsent()) save(K.unsentSetup, { base });
    notify();
    await pushSetup();
  }
  async function pushSetup(force = false) {
    const mark = planUnsent();
    if (!mark || !db || !uidNow || !['control', 'super'].includes(who().role) || locksOn === 'unknown') return;
    if (!canPlan()) return dropPlan();
    const ref = fb.doc(db, 'portal', 'current');
    const sending = JSON.stringify(setup);
    try {
      const result = await fb.runTransaction(db, async (t) => {
        const snap = await t.get(ref);
        const theirs = snap.exists() ? snap.data() : null;
        if (theirs?.json === sending) return { ok: true, setup };
        if (theirs && theirs.rev !== mark.base && !force) return { theirs: cleanSetup(JSON.parse(theirs.json)) };
        const mine = { ...JSON.parse(sending), rev: Math.max(theirs?.rev || 0, mark.base) + 1 };
        t.set(ref, { json: JSON.stringify(mine), rev: mine.rev, at: fb.serverTimestamp() });
        if (locksOn === 'on') {
          const old = theirs ? cleanSetup(JSON.parse(theirs.json)) : null, lines = planChanges(old, cleanSetup(mine));
          if (lines.length) log(t, 'plan', logText(lines), { event: mine.event.id });
        }
        return { ok: true, setup: mine };
      });
      if (result.theirs) { setupClash = result.theirs; notify(); return; }
      setupClash = null;
      if (JSON.stringify(setup) === sending) { drop(K.unsentSetup); useSetup(result.setup); }
      else { save(K.unsentSetup, { base: result.setup.rev }); setTimeout(pushSetup, 500); }
      notify();
    } catch (e) {
      if (denied(e) && await readLocks()) { if (!canPlan()) dropPlan(); return; }
      onError(e);
    }
  }
  // The seat plan was locked before this change was sent, so go back to the shared one.
  function dropPlan() {
    drop(K.unsentSetup);
    setupClash = null; planRefused = true;
    if (serverSetup) useSetup(serverSetup);
    notify();
  }
  function settleSetup(keepMine) {
    if (keepMine) return pushSetup(true);
    drop(K.unsentSetup);
    useSetup(setupClash);
    setupClash = null;
    notify();
  }

  // ----- live connection -----
  let asking = false;
  // Does the server let this person read? true, false, or null when it cannot be reached.
  const mayRead = () => fb.runTransaction(db, (t) => t.get(fb.doc(db, 'portal', 'current'))).then(() => true, (e) => (denied(e) ? false : null));
  async function askAgain(e) {
    if (asking) return;
    asking = true;
    await new Promise((ok) => setTimeout(ok, 1500));
    const yes = await mayRead();
    asking = false;
    if (yes === false && uidNow) onError(e, true);
  }
  function onError(e, sure = false) {
    const code = String(e?.code || '');
    // New rules reach Firebase's computers one by one, so a person who was let in is asked about once more
    // before this phone forgets the sign-in, which it could not get back offline.
    if (denied(e) && who().ok && !sure) return void askAgain(e);
    if (denied(e)) return setStatus('needcode', who().role === 'super' ? 'This account is not a superadmin any more, or the sign-in ended. Sign in again.' : who().role ? 'You need to sign in again. Enter the current code.' : '');
    if (code.includes('resource-exhausted')) return setStatus('offline', 'The free daily limit was reached. Counts stay on this device. Use backup files.');
    setStatus('offline');
  }
  const fresh = (snap) => { if (!snap.metadata.fromCache) letIn(); else if (status === 'live') setStatus('offline'); };

  // On a slow line this takes longer than the next try, so everybody waits for the same one.
  let connecting = null, tries = 0;
  const connect = () => (connecting ||= reach().finally(() => { connecting = null; }));
  async function reach() {
    if (!config) return;
    try {
      if (!fb) {
        const mod = await import(`./vendor/firebase.js${tries++ ? `?${tries}` : ''}`); // some browsers remember a failed try
        const app = page === 'control' ? mod.initializeApp(config, 'control') : mod.initializeApp(config);
        auth = mod.getAuth(app);
        db = mod.initializeFirestore(app, {});
        if (testing) {
          mod.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
          mod.connectFirestoreEmulator(db, '127.0.0.1', 8080);
        }
        fb = mod;
      }
      await auth.authStateReady();
      if (!auth.currentUser || !who().role || auth.currentUser.isAnonymous === (who().role === 'super')) return setStatus('needcode');
      enter();
    } catch (e) { onError(e); }
  }
  function letIn() {
    const first = !who().ok;
    if (first) save(whoKey, { ...load(whoKey, {}), ok: true });
    setStatus('live');
    if (first) { notify(); beat(); sendHelp(); }
  }
  // Someone the server has let in before starts at once, also offline. Everyone else waits for the answer.
  function enter() {
    uidNow = auth.currentUser.uid;
    save(whoKey, { ...load(whoKey, {}), uid: uidNow });
    cleared = who().role === 'super' || !!who().ok;
    if (cleared) listen(); else setStatus('connecting');
    listenMe();
  }
  const refLocks = () => fb.doc(db, 'portal', 'state');
  function takeLocks(x) {
    const next = cleanState(x), changed = locksOn !== 'on' || JSON.stringify(next) !== JSON.stringify(locks), first = locksOn === 'unknown';
    locksOn = 'on';
    if (!changed) return;
    locks = next;
    save(K.state, locks);
    if (!locks.planLocked) planRefused = false;
    notify();
    if (first) pushSetup();
    pushSoon(first ? 0 : 1000);
  }
  function listenLocks() {
    stopLocks?.();
    stopLocks = fb.onSnapshot(refLocks(), { includeMetadataChanges: true }, (snap) => {
      if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
      takeLocks(snap.data());
      // This document is also touched when a code changes, so a page that is only open finds out too.
      const at = snap.data()?.at?.toMillis?.() || 0;
      if (touched !== null && at !== touched) checkCode();
      touched = at;
    }, (e) => {
      stopLocks = null; locksRetry = Date.now() + 60000;
      if (!denied(e)) return;
      const first = locksOn === 'unknown';
      if (locksOn === 'on') checkCode();
      locksOn = 'rules'; locks = cleanState(NO_STATE); save(K.state, locks);
      notify();
      if (first) { pushSetup(); pushSoon(0); }
    });
  }
  let touched = null; // when the superadmin last changed something
  async function checkCode() {
    try { await fb.runTransaction(db, (t) => t.get(fb.doc(db, 'portal', 'current'))); } catch (e) { if (denied(e)) onError(e); }
  }
  // After a refusal: a server read that works means the code is right and something is locked.
  async function readLocks() {
    if (locksOn === 'rules') return false;
    try { takeLocks((await fb.runTransaction(db, (t) => t.get(refLocks()))).data()); return true; } catch { return false; }
  }
  function log(t, kind, text, { event = eventId(), room = '' } = {}) {
    t.set(fb.doc(fb.collection(db, 'log')), { kind, uid: uidNow, name: (who().name || 'Unknown').slice(0, 60), event, room: String(room).slice(0, 80), text: text.slice(0, 3000), at: fb.serverTimestamp() });
  }
  function listenMe() {
    stopMe?.(); stopMe = null;
    if (who().role === 'super') return;
    const go = () => { if (cleared) return; cleared = true; if (status === 'waiting') { navigator.vibrate?.([200, 100, 200]); setStatus('connecting'); } listen(); };
    stopMe = fb.onSnapshot(fb.doc(db, 'members', uidNow), { includeMetadataChanges: true }, (snap) => {
      if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return; // not the server's answer
      const me = snap.data();
      if (me?.role === 'removed') { removed = true; stopData(); setStatus('needcode'); return; }
      removed = false;
      if (!me) { cleared = false; stopData(); return setStatus('needcode', who().role ? 'You were signed out by the superadmin. To come back, enter the code to ask again.' : ''); }
      if (me.state === 'waiting' || me.state === 'declined') {
        cleared = false; stopData();
        setStatus(me.state === 'waiting' ? 'waiting' : 'needcode', me.state === 'waiting' ? '' : 'Your request was declined. Talk to the control room, then enter the code to ask again.');
      } else go(); // approved, or rules from before approvals existed
    }, (e) => { stopMe = null; meRetry = Date.now() + 60000; if (denied(e)) go(); });
  }
  function stopData() {
    for (const f of [stopSetup, stopCounts, stopPeople, stopHelp, stopLocks, stopWaiting, stopAssign, stopVolunteers]) f?.();
    stopSetup = stopCounts = stopPeople = stopHelp = stopLocks = stopWaiting = stopAssign = stopVolunteers = null;
    stopMine();
    helpDocs = []; people = []; waiting = []; volunteers = []; locksOn = assignState = 'unknown';
  }
  function stopAll() {
    stopData();
    stopMe?.(); stopMe = null;
    superWatch(false);
    uidNow = null; cleared = false;
  }
  function listenAssign() {
    stopAssign?.();
    assignRetry = Date.now() + 60000;
    stopAssign = fb.onSnapshot(fb.collection(db, 'assign'), { includeMetadataChanges: true }, (snap) => {
      if (snap.metadata.fromCache) return; // not the server's answer
      assigned = { rooms: Object.fromEntries(snap.docs.map((d) => { const x = d.data({ serverTimestamps: 'estimate' }); return [d.id, { uid: String(x.uid || ''), name: String(x.name || ''), by: String(x.by || ''), at: x.at?.toMillis?.() || 0 }]; })) };
      assignState = 'on';
      save(K.assign, assigned);
      listenMine(); notify(); beat(); pushSoon();
    }, async (e) => {
      stopAssign = null; assignRetry = Date.now() + 60000;
      if (!denied(e)) return;
      // Only when the sign-in is right does this mean old rules. Otherwise keep the list this phone has.
      if (!(await mayRead())) { assignRetry = Date.now() + 10000; return; }
      assignState = 'rules'; assigned = { rules: true };
      save(K.assign, assigned);
      notify(); pushSoon();
    });
    if (page !== 'control') return;
    stopVolunteers?.();
    stopVolunteers = fb.onSnapshot(fb.query(fb.collection(db, 'members'), fb.where('state', '==', 'approved'), fb.where('role', '==', 'volunteer')), (snap) => {
      volunteers = snap.docs.map((d) => ({ id: d.id, name: String(d.data().name || '') })).sort((x, y) => x.name.localeCompare(y.name));
      notify();
    }, () => { stopVolunteers = null; volunteers = []; });
  }
  // Winners are private. Rules published before script checking existed let volunteers read every count,
  // so the page asks for something only the new rules allow, and keeps the winners closed until then.
  let marksRules = load('bdmo.marksRules', 'unknown'), marksRetry = 0;
  async function checkMarksRules() {
    if (page !== 'control' || marksRules === 'new' || Date.now() < marksRetry) return;
    marksRetry = Date.now() + 60000;
    const now = await fb.runTransaction(db, (t) => t.get(fb.doc(db, 'private', 'marking'))).then(() => 'new', (e) => (denied(e) ? 'old' : null));
    if (!now || now === marksRules || (now === 'old' && !(await mayRead()))) return;
    marksRules = now;
    save('bdmo.marksRules', now);
    notify();
  }
  function listenWaiting() {
    if (page !== 'control') return;
    stopWaiting?.();
    stopWaiting = fb.onSnapshot(fb.query(fb.collection(db, 'members'), fb.where('state', '==', 'waiting')), (snap) => {
      waiting = snap.docs.map((d) => { const x = d.data({ serverTimestamps: 'estimate' }); return { id: d.id, name: String(x.name || ''), role: x.role, at: x.at?.toMillis?.() || 0 }; }).filter((m) => m.role !== 'removed').sort((x, y) => x.at - y.at);
      notify();
    }, () => { stopWaiting = null; waiting = []; });
  }
  function listen() {
    locksOn = 'unknown'; touched = null;
    listenLocks();
    listenAssign();
    stopSetup?.();
    stopSetup = fb.onSnapshot(fb.doc(db, 'portal', 'current'), { includeMetadataChanges: true }, (snap) => {
      fresh(snap);
      if (snap.exists() && !snap.metadata.hasPendingWrites) {
        try {
          const s = cleanSetup(JSON.parse(snap.data().json));
          serverSetup = s;
          if (!planUnsent() && JSON.stringify(s) !== JSON.stringify(setup)) { useSetup(s); notify(); }
        } catch { /* keep the copy we have */ }
      }
    }, (e) => { stopSetup = null; onError(e); });
    listenCounts();
    listenPeople();
    listenHelp();
    listenWaiting();
    checkMarksRules();
    beat();
    pushSetup();
    pushSoon(0);
  }

  // ----- help requests -----
  // A request waits in this list until the server has it, and is shown as not sent until then.
  const helpKey = page === 'control' ? `${K.help}control.` : K.help;
  const outbox = () => load(helpKey + eventId(), []);
  const saveOutbox = (list) => save(helpKey + eventId(), list);
  function listenHelp() {
    stopHelp?.();
    helpDocs = []; if (helpState !== 'rules') helpState = 'loading';
    helpAll = true;
    // Everyone in the team sees every request. Older rules show a volunteer only their own, so then the page
    // keeps to those, and asks again every two minutes.
    const every = fb.collection(db, 'events', eventId(), 'help');
    let all = null, own = null, timer = 0;
    const stop = stopHelp = () => { clearTimeout(timer); all?.(); own?.(); };
    const show = (snap) => {
      helpDocs = snap.docs.map((d) => cleanHelp(d.id, d.data({ serverTimestamps: 'estimate' })));
      helpState = 'on';
      const have = new Set(helpDocs.map((x) => x.id)), left = outbox();
      if (left.some((x) => have.has(x.id))) saveOutbox(left.filter((x) => !have.has(x.id)));
      notify();
    };
    const denied = (e) => String(e?.code).includes('permission-denied');
    const fail = (e) => {
      stop(); stopHelp = null;
      helpState = denied(e) ? 'rules' : 'off';
      extrasRetry = Date.now() + 60000; // new rules can take some minutes to arrive
      notify();
    };
    const openAll = () => {
      all = fb.onSnapshot(every, (snap) => { own?.(); own = null; helpAll = true; show(snap); }, (e) => {
        if (page === 'control' || !denied(e)) return fail(e);
        helpAll = false; timer = setTimeout(openAll, 120000);
        own ||= fb.onSnapshot(fb.query(every, fb.where('uid', '==', uidNow)), show, fail);
      });
    };
    openAll();
  }
  async function sendHelp() {
    if (helpBusy || !db || !uidNow || !who().ok || out() || helpState === 'rules' || !navigator.onLine) return;
    helpBusy = true;
    const e = eventId();
    try {
      for (const x of outbox().filter((y) => !y.sent)) {
        const ref = fb.doc(db, 'events', e, 'help', x.id);
        // A transaction fails when offline instead of queueing out of sight, and never sends one request twice.
        await fb.runTransaction(db, async (t) => {
          if ((await t.get(ref)).exists()) return;
          const { id, sent, ...data } = x;
          t.set(ref, { ...data, uid: uidNow, state: 'open', by: '', replies: [], stateAt: fb.serverTimestamp() });
        });
        if (eventId() === e) saveOutbox(outbox().map((y) => (y.id === x.id ? { ...y, sent: true } : y)));
        notify();
      }
    } catch { /* stays marked as not sent, and is tried again */ }
    helpBusy = false;
  }
  async function changeHelp(id, change) {
    try {
      const ref = fb.doc(db, 'events', eventId(), 'help', id);
      if (!navigator.onLine) return false;
      await fb.runTransaction(db, async (t) => {
        const snap = await t.get(ref);
        if (snap.exists()) { const next = change(snap.data()); t.update(ref, next.state ? { ...next, stateAt: fb.serverTimestamp() } : next); }
      });
      return true;
    } catch { return false; }
  }

  // ----- who is working -----
  function beat() {
    clearTimeout(beatTimer);
    if ((page === 'control' && !inRoom && !beatSent) || !db || !uidNow || !who().ok || !eventId() || out() || !navigator.onLine) return;
    const now = Date.now(), last = beats.at(-1) || 0;
    const mine = { name: who().name || '', room: (page === 'control' ? inRoom : canEdit(scope) && scope) || '', state: document.hidden || (page === 'control' && !inRoom) ? 'away' : 'here' };
    const key = JSON.stringify([eventId(), mine]);
    if (now < beatOffUntil || (key === beatSent && (mine.state === 'away' || now - last < BEAT))) return;
    beats = beats.filter((x) => now - x < 3600000);
    if (beats.length >= BEATS_PER_HOUR) return;
    // Wait a moment while someone flicks between rooms, but say "away" at once, before the phone sleeps.
    if (beatBusy || (!document.hidden && now - last < 5000)) { beatTimer = setTimeout(beat, 5000); return; }
    beatBusy = true;
    beats.push(now);
    fb.setDoc(fb.doc(db, 'events', eventId(), 'presence', uidNow), { ...mine, at: fb.serverTimestamp() })
      .then(() => { beatSent = key; }, () => { beatOffUntil = Date.now() + 10 * 60000; }) // old rules or limit reached: stay quiet, try later
      .finally(() => { beatBusy = false; });
  }
  function listenPeople() {
    if (page !== 'control') return;
    stopPeople?.();
    people = []; if (peopleState !== 'rules') peopleState = 'loading';
    let first = true;
    stopPeople = fb.onSnapshot(fb.collection(db, 'events', eventId(), 'presence'), (snap) => {
      people = snap.docs.map((d) => {
        const x = d.data();
        return { id: d.id, name: String(x.name || 'Unknown'), room: String(x.room || ''), state: x.state, at: x.at?.toMillis?.() || 0 };
      });
      // A line that arrives live was written just now, which shows how far off this computer's clock is.
      if (!first && !snap.metadata.fromCache) clockGap = Math.max(...people.map((p) => p.at)) - Date.now();
      first = false;
      peopleState = 'on';
      notify();
    }, (e) => { stopPeople = null; people = []; peopleState = String(e?.code).includes('permission-denied') ? 'rules' : 'off'; notify(); });
  }
  function takeRemote(e, id, data) {
    let room;
    try { room = JSON.parse(data.json); } catch { return; }
    putRemote(e, id, mergeRoom(remote(e)[id], room));
    putRoom(e, id, room);
  }
  // A volunteer's own rooms are always kept on the phone, so that what others already filled in, such as
  // Sent, is there when the internet goes before the room was opened.
  const mineOn = new Map();
  function stopMine() { for (const f of mineOn.values()) f(); mineOn.clear(); }
  function listenMine() {
    if (page !== 'volunteer' || !db || !uidNow || !cleared || !eventId()) return;
    const e = eventId(), want = new Set(myRooms());
    for (const [id, f] of mineOn) if (!want.has(id)) { f(); mineOn.delete(id); }
    for (const id of want) {
      if (mineOn.has(id)) continue;
      mineOn.set(id, fb.onSnapshot(fb.doc(db, 'events', e, 'counts', id), (snap) => {
        if (snap.exists()) { takeRemote(e, id, snap.data()); notify(); pushSoon(); }
      }, (x) => { mineOn.delete(id); onError(x); }));
    }
  }
  function listenCounts() {
    stopCounts?.(); stopCounts = null;
    if (!db || !uidNow || !scope || !eventId()) return;
    const e = eventId();
    const fail = (x) => { stopCounts = null; onError(x); };
    if (scope === 'all') {
      stopCounts = fb.onSnapshot(fb.collection(db, 'events', e, 'counts'), (snap) => {
        snap.docChanges().forEach((c) => { if (c.type !== 'removed') takeRemote(e, c.doc.id, c.doc.data()); });
        notify();
        pushSoon();
      }, fail);
    } else {
      stopCounts = fb.onSnapshot(fb.doc(db, 'events', e, 'counts', scope), (snap) => {
        if (snap.exists()) { takeRemote(e, snap.id, snap.data()); notify(); pushSoon(); }
      }, fail);
    }
  }

  function pushSoon(ms = 1000) { clearTimeout(pushTimer); pushTimer = setTimeout(push, ms); }
  async function push() {
    if (!db || !uidNow || !cleared || out() || locksOn === 'unknown' || (page === 'volunteer' && assignState === 'unknown')) return;
    if (pushing) { again = true; return; }
    pushing = true;
    try {
      for (const e of allEvents()) {
        for (const id of toSend(e)) {
          if (isFrozen(e)) break; // kept on this device until the counts are reopened
          const ref = fb.doc(db, 'events', e, 'counts', id);
          const send = (withLog) => fb.runTransaction(db, async (t) => {
            const snap = await t.get(ref);
            const theirs = snap.exists() ? cleanJson(snap.data().json) : null;
            const m = mergeRoom(theirs, counts(e)[id]);
            if (theirs && packRoom(m) === packRoom(theirs)) return m;
            t.set(ref, { json: packRoom(m), by: who().name || '', at: fb.serverTimestamp() });
            const lines = withLog ? countChanges(theirs, m, who().name) : [];
            if (lines.length) log(t, 'counts', logText(lines), { event: e, room: roomLabel(id) });
            return m;
          });
          let merged;
          try { merged = await send(locksOn === 'on'); } catch (x) {
            if (!denied(x) || !(await readLocks())) throw x;
            if (isFrozen(e)) break;
            // The log must never hold up a count. If it is still refused, the room was just given to somebody else.
            try { merged = await send(false); } catch (y) {
              if (!denied(y) || page !== 'volunteer') throw y;
              if (assignState === 'rules') { assignState = 'unknown'; listenAssign(); break; }
              continue;
            }
          }
          putRemote(e, id, merged);
          putRoom(e, id, merged);
          setStatus('live');
          notify();
        }
      }
    } catch (e) { onError(e); }
    pushing = false;
    if (again) { again = false; pushSoon(); }
  }
  const roomLabel = (id) => { if (isMarking(id)) return `${CAT_NAME[id.split('~')[0]] || id} script checking`; const hand = id.endsWith('~in'), base = hand ? id.slice(0, -3) : id; return `${setup.rooms.find((r) => r.id === base)?.name || base}${hand ? ', handover' : ''}`; };
  const cleanJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

  let checkAt = 0, deskAt = 0;
  setInterval(() => {
    saveAgain();
    if (!config) return;
    if (!fb || (!uidNow && !out())) return void connect();
    if (!stopMe && uidNow && who().role !== 'super' && navigator.onLine && Date.now() > meRetry) listenMe();
    if (!cleared) return;
    beat();
    sendHelp();
    if (!out() && uidNow && navigator.onLine && !stopHelp && Date.now() > extrasRetry) { listenHelp(); if (!stopPeople) listenPeople(); if (!stopWaiting) listenWaiting(); }
    if (out() || !navigator.onLine) return;
    // One failed save must not leave "Offline" on the screen while everything else arrives.
    if (status === 'offline' && !problem && stopSetup && Date.now() > checkAt) { checkAt = Date.now() + 30000; mayRead().then((yes) => { if (yes && status === 'offline' && !problem && navigator.onLine) setStatus('live'); }); }
    if (page === 'control' && Date.now() > deskAt) { deskAt = Date.now() + 60000; if (!stopWaiting) listenWaiting(); if (!stopVolunteers && stopAssign) listenAssign(); }
    checkMarksRules();
    if (!stopLocks && Date.now() > locksRetry) listenLocks();
    if (!stopAssign && Date.now() > assignRetry) listenAssign();
    listenMine();
    if (!stopSetup) listen();
    else if (scope && !stopCounts) listenCounts();
    if (planUnsent() && !setupClash) pushSetup();
    if (allEvents().some((e) => !isFrozen(e) && toSend(e).length)) push();
  }, 10000);
  addEventListener('online', () => { if (uidNow) { pushSoon(0); sendHelp(); } else connect(); });
  addEventListener('offline', () => { if (status === 'live') setStatus('offline'); });
  addEventListener('visibilitychange', () => { beat(); if (document.hidden && uidNow) pushSoon(0); });
  addEventListener('storage', (ev) => {
    if (ev.key?.startsWith(K.counts)) {
      const e = ev.key.slice(K.counts.length), disk = load(ev.key, {}), mine = counts(e);
      for (const id of Object.keys(disk)) mine[id] = mergeRoom(mine[id], disk[id]);
      notify();
    } else if (ev.key?.startsWith(K.remote)) { delete remoteCache[ev.key.slice(K.remote.length)]; notify(); }
    else if (ev.key === setupKey) { const s = load(setupKey, null); if (s) { useSetup(cleanSetup(s)); notify(); } }
  });
  addEventListener('beforeunload', (ev) => { if (config && !out() && !isFrozen(eventId()) && toSend().length) ev.preventDefault(); });

  // ----- superadmin -----
  const superReady = () => {
    if (who().role !== 'super' || !uidNow) throw new Error('Sign in as superadmin first.');
    if (!navigator.onLine) throw new Error('This needs internet. Nothing was changed.');
  };
  const explain = (e) => (e?.code === undefined ? e : new Error(denied(e) ? 'Firebase refused this. Nothing was changed. Check that you are still signed in and that the newest rules are published.' : 'Could not reach Firebase. Check the internet and try again.'));
  // Every superadmin action and its log entry are saved together, or not at all.
  async function act(kind, text, fn, more) {
    superReady();
    try {
      await fb.runTransaction(db, async (t) => { const said = await fn(t); log(t, kind, said || text, more); });
    } catch (e) { throw explain(e); }
  }
  const setLocks = (change, kind, text) => act(kind, text, async (t) => {
    const now = cleanState((await t.get(refLocks())).data());
    t.set(refLocks(), { ...now, ...change, by: who().name || '', at: fb.serverTimestamp() });
  }).then(readLocks);
  function superWatch(on, size = 50) {
    if (on && desk?.size === size) return;
    for (const f of stopDesk) f();
    stopDesk = [];
    desk = on ? { members: [], admins: [], codes: null, log: null, ...desk, size } : null;
    if (!on) return;
    const all = (name, more) => (more ? fb.query(fb.collection(db, name), ...more) : fb.collection(db, name));
    const put = (key, ref, read) => stopDesk.push(fb.onSnapshot(ref, (snap) => { if (desk) { desk[key] = read(snap); notify(); } }, () => {}));
    const rows = (snap) => snap.docs.map((d) => { const x = d.data({ serverTimestamps: 'estimate' }); return { ...x, id: d.id, at: x.at?.toMillis?.() || 0 }; });
    put('members', all('members'), rows);
    put('admins', all('admins'), rows);
    put('codes', fb.doc(db, 'private', 'codes'), (snap) => snap.data() || { volunteer: '', control: '' });
    put('log', all('log', [fb.orderBy('at', 'desc'), fb.limit(size)]), rows);
  }
  const cleanEmail = (s) => s.trim().toLowerCase();
  const signInProblem = (e) => {
    const c = String(e?.code || '');
    if (/invalid-credential|wrong-password|user-not-found|invalid-email|invalid-login|missing-/.test(c)) return 'That email or password is not right.';
    if (/operation-not-allowed|configuration-not-found/.test(c)) return 'Email and password sign-in is not turned on in Firebase yet.';
    if (c.includes('too-many')) return 'Too many tries. Wait a few minutes, or use Forgot password.';
    return 'Could not connect. Check the internet and try again.';
  };
  const superadmin = {
    async signIn(email, password) {
      if (!fb) await connect();
      if (!fb) throw new Error('No internet. Superadmin sign-in needs it.');
      try { await fb.signInWithEmailAndPassword(auth, cleanEmail(email), password); } catch (e) { throw new Error(signInProblem(e)); }
      const id = auth.currentUser.uid;
      const leave = async (message, more) => { await superadmin.signOut(); throw Object.assign(new Error(message), more); };
      stopAll();
      let mine;
      try { mine = await fb.getDoc(fb.doc(db, 'admins', id)); } catch (e) { return leave(denied(e) ? 'The new security rules are not published in Firebase yet.' : 'Could not connect. Check the internet and try again.'); }
      if (!mine.exists()) return leave('The password is right, but this account is not a superadmin yet.', { id });
      removed = false; cleared = true;
      save(whoKey, { name: String(mine.data().name || who().name || 'Superadmin').slice(0, 60), role: 'super' });
      uidNow = id;
      setStatus('connecting');
      beatOffUntil = 0;
      listen();
      // From the first superadmin sign-in on, the seat plan belongs to superadmins.
      await fb.runTransaction(db, async (t) => {
        if ((await t.get(refLocks())).exists()) return;
        t.set(refLocks(), { ...NO_STATE, planLocked: true, by: who().name, at: fb.serverTimestamp() });
        log(t, 'locks', 'Superadmin set up. Only superadmins can change the seat plan.');
      }).catch(() => {});
    },
    async signOut() {
      stopAll();
      save(whoKey, { name: who().name });
      if (auth?.currentUser) await fb.signOut(auth).catch(() => {});
      setStatus('needcode');
      notify();
    },
    async forgot(email) {
      if (!fb) await connect();
      if (!fb) throw new Error('No internet.');
      try { await fb.sendPasswordResetEmail(auth, cleanEmail(email)); } catch (e) { if (!String(e?.code).includes('user-not-found')) throw new Error(signInProblem(e)); }
    },
    get data() { return desk; },
    get id() { return uidNow; },
    get size() { return desk?.size; },
    get first() { const me = desk?.admins.find((a) => a.id === uidNow); return !!me && !me.addedBy; },
    watch: (on, size) => { if (on ? who().role === 'super' && db && uidNow : desk) superWatch(on, size); },
    async freeze(on) {
      await setLocks({ frozen: on ? eventId() : '' }, 'locks', on ? 'Counts locked' : 'Counts reopened');
    },
    lockPlan: (on) => setLocks({ planLocked: on }, 'locks', on ? 'Only superadmins can change the seat plan' : 'The control room can change the seat plan'),
    tell: (text) => setLocks({ message: { id: uid(), text: text.trim().slice(0, 300), by: who().name || '', at: Date.now() } }, 'message', `Message to everyone: ${text.trim().slice(0, 300)}`),
    untell: () => setLocks({ message: {} }, 'message', 'Message taken down'),
    setCodes: (codes) => act('codes', '', async (t) => {
      const ref = fb.doc(db, 'private', 'codes'), old = (await t.get(ref)).data() || {};
      const changed = [['volunteer', 'Volunteer'], ['control', 'Control room']].filter(([k]) => old[k] !== codes[k]).map(([, n]) => n);
      const now = cleanState((await t.get(refLocks())).data());
      t.set(ref, codes);
      t.set(refLocks(), { ...now, by: who().name || '', at: fb.serverTimestamp() });
      return `${changed.join(' and ') || 'No'} code changed`; // never the codes themselves
    }),
    // Takes the approval away, then clears the person so they can ask again. The rules allow this only in two steps.
    // If the second step fails they stay out, in the list with the "Let back in" button.
    async remove(m) {
      const ref = fb.doc(db, 'members', m.id);
      await act('people', `${m.name} removed (${m.role === 'control' ? 'control room' : 'volunteer'})`, (t) => { t.update(ref, { role: 'removed', at: fb.serverTimestamp() }); });
      await fb.runTransaction(db, async (t) => { t.delete(ref); }).catch(() => {});
    },
    allow: (m) => act('people', `${m.name} can sign in again`, (t) => { t.delete(fb.doc(db, 'members', m.id)); }),
    // Makes the account with a password nobody knows, then emails the person a link to choose their own.
    async add(name, email, id = '') {
      superReady();
      let where = id;
      if (!where) {
        const app = fb.initializeApp(config, `new-${uid()}`), other = fb.getAuth(app);
        if (testing) fb.connectAuthEmulator(other, 'http://127.0.0.1:9099', { disableWarnings: true });
        try {
          const secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) => x.toString(16).padStart(2, '0')).join('');
          where = (await fb.createUserWithEmailAndPassword(other, cleanEmail(email), `Aa1!${secret}`)).user.uid;
        } catch (e) {
          const c = String(e?.code || '');
          if (c.includes('already-in-use')) throw Object.assign(new Error('This address already has an account, and it may not have been made by its owner. Ask them to open Superadmin sign-in, press Forgot password, choose a new password, sign in, and send you the ID they see. Then type that ID below.'), { needId: true });
          if (c.includes('invalid-email')) throw new Error('That email address is not right.');
          throw new Error(signInProblem(e));
        } finally { await fb.signOut(other).catch(() => {}); fb.deleteApp(app).catch(() => {}); }
      }
      await act('people', `${name} added as superadmin`, (t) => { t.set(fb.doc(db, 'admins', where), { name, email: cleanEmail(email), addedBy: uidNow, at: fb.serverTimestamp() }); });
      const canPublish = await putLive(`publishers/${where}`, true).then(() => true, () => false);
      if (!id) await superadmin.forgot(email);
      return { canPublish };
    },
    // Replaces the whole list in one step, so students never meet half of it. An empty list takes it away.
    async putStudents(list, districts) {
      superReady();
      const students = Object.fromEntries(list.map((s) => [`${s.cat}-${s.roll}`, { n: s.name, c: s.cls, d: s.district, v: s.division }]));
      await putLive('', { students: list.length ? students : null, studentsInfo: list.length ? { at: { '.sv': 'timestamp' }, count: list.length, districts: districts.join(', ') } : null }, 'PATCH');
      await act('students', list.length ? `Student information uploaded, ${list.length} students` : 'Student information deleted', () => {}).catch(() => {});
    },
    async drop(a) {
      await act('people', `${a.name} is not a superadmin any more`, (t) => { t.delete(fb.doc(db, 'admins', a.id)); });
      await putLive(`publishers/${a.id}`, null).catch(() => {});
    },
    async publish() {
      superReady();
      const plan = publicPlan(setup);
      await putLive('plan', { json: JSON.stringify(plan), at: { '.sv': 'timestamp' } });
      await act('publish', `Seat plan published to students, ${plan.rooms.length} rooms`, () => {}).catch(() => {});
      return plan;
    },
    // Puts rooms, times and every number back to what the file says. Notes are only added.
    async restore(text) {
      superReady();
      const b = readBundle(text);
      if (isFrozen(b.setup.event.id)) throw new Error('Counts are locked. Reopen them first.');
      const e = b.setup.event.id;
      try {
        const snap = await fb.getDocs(fb.collection(db, 'events', e, 'counts'));
        if (snap.metadata.fromCache) throw new Error('Could not reach Firebase. Check the internet and try again.');
        snap.docs.forEach((d) => takeRemote(e, d.id, d.data()));
      } catch (x) { throw explain(x); }
      const samePlan = JSON.stringify(publicPlan(b.setup)) === JSON.stringify(publicPlan(setup));
      const edits = restoreEdits(counts(e), b.counts);
      await act('restore', `Backup by ${b.by || 'unknown'} from ${new Date(b.at || 0).toLocaleString('en-GB')} opened: ${edits.length} ${edits.length === 1 ? 'number' : 'numbers'} changed${samePlan ? '' : ', rooms and times put back'}`, () => {}, { event: e });
      if (!samePlan) await saveSetup(b.setup);
      const by = `${who().name || 'Superadmin'} (backup)`.slice(0, 60), at = Date.now();
      for (const [id, key, v] of edits) putRoom(e, id, { f: { [key]: setReg(counts(e)[id]?.f[key], v, by, at) }, n: {} });
      for (const [id, r] of Object.entries(b.counts)) if (Object.keys(r.n).length) putRoom(e, id, { f: {}, n: r.n });
      notify();
      pushSoon(0);
      return { changed: edits.length, plan: !samePlan };
    },
  };
  async function putLive(path, value, method = 'PUT') {
    const url = liveUrl(path, await auth.currentUser.getIdToken());
    let res;
    try { res = await fetch(url, { method, body: JSON.stringify(value) }); } catch { throw Object.assign(new Error('One-button publishing did not work. Either there is no internet, or Realtime Database is not created in Firebase yet.'), { setup: true }); }
    if (!res.ok) throw Object.assign(new Error(res.status === 401 ? 'Firebase refused to publish. Paste the publishing rules below into Realtime Database.' : res.status === 404 ? 'Realtime Database is not created in Firebase yet.' : `Publishing failed (${res.status}). Try again.`), { setup: true });
  }

  return {
    superadmin,
    // May this page show anything? Without Firebase a name is enough, because then nothing is shared.
    get open() { const w = who(); return config ? !!w.ok && !!w.name && !out() : !!w.name; },
    get waiting() { return waiting; },
    async approve(m, yes) {
      if (!navigator.onLine) throw new Error('This needs internet. Nothing was changed.');
      try {
        await fb.runTransaction(db, async (t) => {
          t.update(fb.doc(db, 'members', m.id), { state: yes ? 'approved' : 'declined', okBy: (who().name || 'Control room').slice(0, 60), okAt: fb.serverTimestamp() });
          log(t, 'approve', `${m.name || 'Unknown'} ${yes ? 'approved' : 'declined'} (${m.role === 'control' ? 'control room' : 'volunteer'})`);
        });
      } catch (e) {
        // Two people can press at the same moment, and then the second is refused.
        if (denied(e) && !waiting.some((x) => x.id === m.id)) return;
        throw explain(e);
      }
    },
    get marksRules() { return marksRules; },
    get marksPrivate() { return !config || marksRules === 'new'; },
    get frozen() { return isFrozen(eventId()); },
    get planLocked() { return !!who().role && !canPlan(); },
    get planRefused() { return planRefused; },
    get locks() { return locks; },
    get message() { const m = locks.message; return m.text && Date.now() - m.at < 12 * 3600000 ? m : null; },
    configured: !!config,
    subscribe: (f) => listeners.add(f),
    get status() { return status; },
    get problem() { return problem; },
    get storageFailed() { return unsaved.size > 0; },
    get setup() { return setup; },
    get setupClash() { return setupClash; },
    get setupUnsent() { return !!planUnsent(); },
    get who() { return who(); },
    get helpState() { return helpState; },
    get helpAll() { return helpAll && helpState === 'on'; },
    get help() {
      const have = new Set(helpDocs.map((x) => x.id));
      return [...outbox().filter((x) => !have.has(x.id)).map((x) => cleanHelp(x.id, { ...x, state: x.sent ? 'open' : 'unsent' })), ...helpDocs].sort((a, b) => b.made - a.made);
    },
    askHelp({ kind, text, room, roomName }) {
      saveOutbox([...outbox(), { id: uid(), name: who().name || 'Unknown', kind, text: text.slice(0, 300), room, roomName, made: Date.now() }]);
      notify();
      sendHelp();
    },
    async cancelHelp(id) {
      const x = outbox().find((y) => y.id === id);
      if (x && !x.sent && !helpBusy) { saveOutbox(outbox().filter((y) => y.id !== id)); notify(); return true; }
      return changeHelp(id, () => ({ state: 'cancelled' }));
    },
    answerHelp: (id, state, reply) => changeHelp(id, (x) => ({
      state, by: who().name || 'Control room',
      replies: reply ? [...(x.replies || []), { t: reply.slice(0, 300), by: who().name || 'Control room', at: Date.now() }].slice(-30) : x.replies || [],
    })),
    // A reply leaves the state alone. Only the control room changes that.
    replyHelp: (id, reply) => changeHelp(id, (x) => ({ replies: [...(x.replies || []), { t: reply.slice(0, 300), by: who().name || 'Unknown', at: Date.now() }] })),
    get uid() { return uidNow; },
    get people() { return people; },
    get peopleState() { return peopleState; },
    get clockGap() { return clockGap; },
    get counts() { return counts(); },
    room: (id) => counts()[id] || emptyRoom(),
    unsent: () => toSend(),
    blocked: () => { const go = new Set(toSend()); return unsent().filter((id) => !go.has(id)); },
    holder, canEdit,
    // Offline, and nothing about this room ever reached this phone.
    unseen: (id) => !!config && status !== 'live' && !remote()[id] && !counts()[id],
    // Is this page held to assigned rooms?
    get limited() { return !!config && page === 'volunteer' && !assigned.rules; },
    get assignState() { return assignState; },
    get volunteers() { return volunteers; },
    get roomNews() {
      const seen = load(K.mine, {}), before = seen.uid === myId() ? seen.ids : [], now = myRooms();
      return { added: now.filter((id) => !before.includes(id)), removed: before.filter((id) => !now.includes(id)) };
    },
    // Rooms given to this person that this phone's plan does not have. They must never just be missing.
    get lostRooms() { return myRooms().filter((id) => !setup.rooms.some((r) => r.id === id)); },
    get strayRooms() { return Object.keys(assigned.rooms || {}).filter((id) => holder(id) && !setup.rooms.some((r) => r.id === id)); },
    seenRooms() { save(K.mine, { uid: myId(), ids: myRooms() }); notify(); },
    async assign(id, person) {
      if (!navigator.onLine) throw new Error('This needs internet. Nothing was changed.');
      try {
        await fb.runTransaction(db, async (t) => {
          const ref = fb.doc(db, 'assign', id), old = (await t.get(ref)).data();
          if ((old?.uid || '') === (person?.id || '')) return;
          t.set(ref, { uid: person?.id || '', name: (person?.name || '').slice(0, 60), by: (who().name || 'Control room').slice(0, 60), at: fb.serverTimestamp() });
          log(t, 'assign', `${old?.uid ? old.name : 'Nobody'} → ${person ? person.name : 'Nobody'}`, { room: roomLabel(id) });
        });
      } catch (e) { throw explain(e); }
    },
    isUnsent: (id) => isUnsent(eventId(), id),

    async start() {
      const saved = load(setupKey, null) || load(K.setup, null);
      try { if (saved) setup = cleanSetup(saved); } catch { /* fall through to the site plan */ }
      // Until the control room saves a plan, follow the one published with the site.
      if (!setup || setup.rev === 0) {
        try { useSetup((await loadSitePlan()).plan); } catch (e) { if (!setup) throw e; }
      }
      notify();
      connect();
    },
    setName(name) { save(whoKey, { ...who(), name: name.trim().slice(0, 60) }); notify(); },
    async join(name, role, code) {
      // Firebase waits for ever on a dead line. Without knowing the old answer, an approval could be lost.
      const soon = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('slow')), 20000))]);
      const before = load(whoKey, {}), mine = { name: name.trim().slice(0, 60) };
      save(whoKey, { ...before, ...mine });
      if (navigator.onLine && !fb) await connect();
      if (!fb || !navigator.onLine) throw new Error('No internet. Signing in needs it.');
      try {
        if (auth.currentUser && !auth.currentUser.isAnonymous) { stopAll(); save(whoKey, mine); await fb.signOut(auth); }
        if (!auth.currentUser) await fb.signInAnonymously(auth);
        const ref = fb.doc(db, 'members', auth.currentUser.uid), old = (await soon(fb.getDoc(ref))).data();
        const me = { ...mine, role, code: code.trim(), at: fb.serverTimestamp() };
        const same = old?.state === 'approved' && old.role === role && old.code === me.code;
        try { await soon(fb.setDoc(ref, { ...me, state: same ? 'approved' : 'waiting' })); } catch (e) {
          if (!denied(e) || removed) throw e;
          await soon(fb.setDoc(ref, me)); // rules from before approvals existed do not know "state"
        }
      } catch (e) {
        const c = String(e?.code || '');
        if (c.includes('permission-denied') && removed) throw new Error('The superadmin removed this device. Ask the superadmin to let you back in.');
        if (c.includes('permission-denied')) throw new Error(`That code is not right. Check it with the control room.${role === 'volunteer' ? ' The control room code works only on the control room page.' : ''}`);
        if (c.includes('operation-not-allowed') || c.includes('admin-restricted') || c.includes('configuration-not-found')) throw new Error('Anonymous sign-in is not turned on in Firebase yet.');
        throw new Error('Could not connect. Check the internet and try again.');
      }
      removed = false;
      stopAll();
      save(whoKey, { ...mine, role });
      setStatus('connecting');
      beatOffUntil = 0;
      enter();
    },
    watch(roomId) { if (scope !== roomId) { scope = roomId; listenCounts(); beat(); } },
    work(roomId) { if (inRoom !== roomId) { inRoom = roomId; beat(); } },
    setValue(roomId, key, v, seenIds) {
      if (isFrozen(eventId()) || !canEdit(roomId)) return;
      const room = this.room(roomId);
      putRoom(eventId(), roomId, { f: { [key]: setReg(room.f[key], v, who().name || 'Unknown', Date.now(), seenIds) }, n: {} });
      notify();
      pushSoon();
    },
    addNote(roomId, text) {
      const t = text.trim().slice(0, 500);
      if (!t || isFrozen(eventId()) || !canEdit(roomId)) return;
      putRoom(eventId(), roomId, { f: {}, n: { [uid()]: { by: who().name || 'Unknown', at: Date.now(), t } } });
      notify();
      pushSoon();
    },
    saveSetup, settleSetup, loadSitePlan,
    exportText: (all = page === 'control') => makeBundle(setup, all ? counts() : Object.fromEntries(Object.entries(counts()).filter(([id]) => !isMarking(id))), who().name || ''),
    importText(text) {
      const b = readBundle(text);
      const otherEvent = b.setup.event.id !== eventId();
      if (isFrozen(b.setup.event.id)) throw new Error('Counts are locked. Nothing was imported.');
      if (otherEvent) {
        // Volunteers receive the baseline this way. The control room must not lose its own event.
        if (page === 'control' && setup.rev > 0) throw new Error(`This file is for "${b.setup.event.name}", not the current event. Nothing was imported.`);
        // Once the shared plan has arrived, an old file must not take this phone back to another event.
        if (serverSetup) throw new Error(`This file is for "${b.setup.event.name}", not the current event. Nothing was imported.`);
        useSetup(b.setup);
      } else if (b.setup.rev > setup.rev && !(serverSetup && (page === 'volunteer' || status === 'live')) && !planUnsent() && (!who().role || page !== 'control' || canPlan())) useSetup(b.setup);
      const before = countConflicts();
      let changed = 0;
      for (const [id, r] of Object.entries(b.counts)) {
        if (page !== 'control' && isMarking(id)) continue;
        const was = packRoom(this.room(id));
        putRoom(eventId(), id, r);
        if (packRoom(this.room(id)) !== was) changed++;
      }
      notify();
      pushSoon();
      return { by: b.by, changed, conflicts: countConflicts() - before };
    },
  };
  function countConflicts() { return Object.values(counts()).reduce((t, r) => t + conflictsIn(r).length, 0); }
}
