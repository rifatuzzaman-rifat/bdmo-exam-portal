// Keeps this device's copy, and syncs it with Firestore when it can.
// Every change is written to the device first. A room is "unsent" while the
// device holds anything the server's last known copy does not.
import { cleanSetup, mergeRoom, packRoom, emptyRoom, readBundle, makeBundle, conflictsIn, roomHasData, setReg, uid, cleanHelp } from './core.js';
import { firebaseConfig as realConfig } from './config.js';

const testing = ['localhost', '127.0.0.1'].includes(location.hostname) && localStorage.getItem('bdmo.emulator');
const config = testing ? { apiKey: 'demo', projectId: 'demo-bdmo', appId: 'demo' } : realConfig;

const K = { setup: 'bdmo.setup', who: 'bdmo.who', unsentSetup: 'bdmo.setupUnsent', counts: 'bdmo.counts.', remote: 'bdmo.remote.', help: 'bdmo.help.' };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

export function createStore({ page }) {
  let fb = null, db = null, auth = null, uidNow = null;
  let setup = null, countsCache = {}, remoteCache = {};
  let scope = page === 'control' ? 'all' : null; // a room id, 'all' or null
  let inRoom = null; // the room this person works in, when they use the control room for both jobs
  let stopSetup = null, stopCounts = null, pushTimer = null, pushing = false, again = false;
  let status = config ? 'connecting' : 'files';
  let problem = '', setupClash = null, storageFailed = false;
  // Who is working: a small extra that must never get in the way of the counts.
  const BEAT = 5 * 60000, BEATS_PER_HOUR = 40; // keeps 40 phones well inside the free daily limits
  let people = [], peopleState = 'off', stopPeople = null, clockGap = 0;
  let beatSent = '', beatBusy = false, beatOffUntil = 0, beatTimer = null, beats = [];
  let helpDocs = [], helpState = 'off', stopHelp = null, helpBusy = false, extrasRetry = 0;
  const listeners = new Set();
  const notify = () => listeners.forEach((f) => f());
  const setStatus = (s, p = '') => { if (s !== status || p !== problem) { status = s; problem = p; notify(); } };

  const save = (k, v) => {
    try { localStorage.setItem(k, JSON.stringify(v)); storageFailed = false; } catch { storageFailed = true; }
  };
  // The control room and the room report each keep their own sign-in, so both can be open in one browser.
  const whoKey = page === 'control' ? 'bdmo.who.control' : K.who;
  const who = () => {
    const w = load(whoKey, {});
    return w.role && w.role !== page ? { name: w.name } : w;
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
    return roomHasData(m) && packRoom(m) !== packRoom(r || emptyRoom());
  };
  const unsent = (e = eventId()) => Object.keys(counts(e)).filter((id) => isUnsent(e, id));
  const allEvents = () => Object.keys(localStorage).filter((k) => k.startsWith(K.counts)).map((k) => k.slice(K.counts.length));

  // ----- setup -----
  function useSetup(s) {
    const changedEvent = s.event.id !== eventId();
    setup = s;
    save(K.setup, s);
    if (changedEvent && db && uidNow) { listenCounts(); listenPeople(); listenHelp(); beat(); }
  }
  async function loadSitePlan() {
    const res = await fetch('data.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('The seat plan could not be loaded.');
    return cleanSetup(await res.json());
  }

  async function saveSetup(next) {
    const base = setup?.rev || 0;
    const s = cleanSetup({ ...next, rev: base + 1, by: who().name || '', at: Date.now() });
    useSetup(s);
    if (config && !load(K.unsentSetup, null)) save(K.unsentSetup, { base });
    notify();
    await pushSetup();
  }
  async function pushSetup(force = false) {
    const mark = load(K.unsentSetup, null);
    if (!mark || !db || !uidNow || who().role !== 'control') return;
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
        return { ok: true, setup: mine };
      });
      if (result.theirs) { setupClash = result.theirs; notify(); return; }
      setupClash = null;
      if (JSON.stringify(setup) === sending) { localStorage.removeItem(K.unsentSetup); useSetup(result.setup); }
      else { save(K.unsentSetup, { base: result.setup.rev }); setTimeout(pushSetup, 500); }
      notify();
    } catch (e) { onError(e); }
  }
  function settleSetup(keepMine) {
    if (keepMine) return pushSetup(true);
    localStorage.removeItem(K.unsentSetup);
    useSetup(setupClash);
    setupClash = null;
    notify();
  }

  // ----- live connection -----
  function onError(e) {
    const code = String(e?.code || '');
    if (code.includes('permission-denied') || code.includes('unauthenticated')) return setStatus('needcode', who().role ? 'The access code was changed or is not right. Enter the current code.' : '');
    if (code.includes('resource-exhausted')) return setStatus('offline', 'The free daily limit was reached. Counts stay on this device. Use backup files.');
    setStatus('offline');
  }
  const fresh = (snap) => { if (!snap.metadata.fromCache) setStatus('live'); else if (status === 'live') setStatus('offline'); };

  async function connect() {
    if (!config) return;
    try {
      if (!fb) {
        const mod = await import('./vendor/firebase.js');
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
      if (!auth.currentUser || !who().role) return setStatus('needcode');
      uidNow = auth.currentUser.uid;
      listen();
    } catch (e) { onError(e); }
  }
  function listen() {
    stopSetup?.();
    stopSetup = fb.onSnapshot(fb.doc(db, 'portal', 'current'), { includeMetadataChanges: true }, (snap) => {
      fresh(snap);
      if (snap.exists() && !snap.metadata.hasPendingWrites) {
        try {
          const s = cleanSetup(JSON.parse(snap.data().json));
          if (!load(K.unsentSetup, null) && JSON.stringify(s) !== JSON.stringify(setup)) { useSetup(s); notify(); }
        } catch { /* keep the copy we have */ }
      }
    }, (e) => { stopSetup = null; onError(e); });
    listenCounts();
    listenPeople();
    listenHelp();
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
    const all = fb.collection(db, 'events', eventId(), 'help');
    stopHelp = fb.onSnapshot(page === 'control' ? all : fb.query(all, fb.where('uid', '==', uidNow)), (snap) => {
      helpDocs = snap.docs.map((d) => cleanHelp(d.id, d.data({ serverTimestamps: 'estimate' })));
      helpState = 'on';
      const have = new Set(helpDocs.map((x) => x.id)), left = outbox();
      if (left.some((x) => have.has(x.id))) saveOutbox(left.filter((x) => !have.has(x.id)));
      notify();
    }, (e) => {
      stopHelp = null;
      helpState = String(e?.code).includes('permission-denied') ? 'rules' : 'off';
      extrasRetry = Date.now() + 60000; // new rules can take some minutes to arrive
      notify();
    });
  }
  async function sendHelp() {
    if (helpBusy || !db || !uidNow || status === 'needcode' || helpState === 'rules' || !navigator.onLine) return;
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
        if (snap.exists()) t.update(ref, { ...change(snap.data()), stateAt: fb.serverTimestamp() });
      });
      return true;
    } catch { return false; }
  }

  // ----- who is working -----
  function beat() {
    clearTimeout(beatTimer);
    if ((page === 'control' && !inRoom && !beatSent) || !db || !uidNow || !eventId() || status === 'needcode' || !navigator.onLine) return;
    const now = Date.now(), last = beats.at(-1) || 0;
    const mine = { name: who().name || '', room: (page === 'control' ? inRoom : scope) || '', state: document.hidden || (page === 'control' && !inRoom) ? 'away' : 'here' };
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
    if (!db || !uidNow || status === 'needcode') return;
    if (pushing) { again = true; return; }
    pushing = true;
    try {
      for (const e of allEvents()) {
        for (const id of unsent(e)) {
          const ref = fb.doc(db, 'events', e, 'counts', id);
          const merged = await fb.runTransaction(db, async (t) => {
            const snap = await t.get(ref);
            const theirs = snap.exists() ? cleanJson(snap.data().json) : null;
            const m = mergeRoom(theirs, counts(e)[id]);
            if (!theirs || packRoom(m) !== packRoom(theirs)) t.set(ref, { json: packRoom(m), by: who().name || '', at: fb.serverTimestamp() });
            return m;
          });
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
  const cleanJson = (s) => { try { return JSON.parse(s); } catch { return null; } };

  setInterval(() => {
    if (!config) return;
    if (!fb || (!uidNow && status !== 'needcode')) return void connect();
    beat();
    sendHelp();
    if (status !== 'needcode' && uidNow && navigator.onLine && !stopHelp && Date.now() > extrasRetry) { listenHelp(); if (!stopPeople) listenPeople(); }
    if (status === 'needcode' || !navigator.onLine) return;
    if (!stopSetup) listen();
    else if (scope && !stopCounts) listenCounts();
    if (load(K.unsentSetup, null) && !setupClash) pushSetup();
    if (allEvents().some((e) => unsent(e).length)) push();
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
    else if (ev.key === K.setup) { const s = load(K.setup, null); if (s) { useSetup(cleanSetup(s)); notify(); } }
  });
  addEventListener('beforeunload', (ev) => { if (config && status !== 'needcode' && unsent().length) ev.preventDefault(); });

  return {
    configured: !!config,
    subscribe: (f) => listeners.add(f),
    get status() { return status; },
    get problem() { return problem; },
    get storageFailed() { return storageFailed; },
    get setup() { return setup; },
    get setupClash() { return setupClash; },
    get setupUnsent() { return !!load(K.unsentSetup, null); },
    get who() { return who(); },
    get helpState() { return helpState; },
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
    get uid() { return uidNow; },
    get people() { return people; },
    get peopleState() { return peopleState; },
    get clockGap() { return clockGap; },
    get counts() { return counts(); },
    room: (id) => counts()[id] || emptyRoom(),
    unsent: () => unsent(),
    isUnsent: (id) => isUnsent(eventId(), id),

    async start() {
      const saved = load(K.setup, null);
      try { if (saved) setup = cleanSetup(saved); } catch { /* fall through to the site plan */ }
      // Until the control room saves a plan, follow the one published with the site.
      if (!setup || setup.rev === 0) {
        try { useSetup(await loadSitePlan()); } catch (e) { if (!setup) throw e; }
      }
      notify();
      connect();
    },
    setName(name) { save(whoKey, { ...who(), name: name.trim().slice(0, 60) }); notify(); },
    async join(name, role, code) {
      save(whoKey, { name: name.trim().slice(0, 60) });
      if (!fb) await connect();
      if (!fb) throw new Error('No internet. You can work offline and enter the code later.');
      try {
        if (!auth.currentUser) await fb.signInAnonymously(auth);
        await fb.setDoc(fb.doc(db, 'members', auth.currentUser.uid), { name: who().name, role, code: code.trim(), at: fb.serverTimestamp() });
      } catch (e) {
        const c = String(e?.code || '');
        if (c.includes('permission-denied')) throw new Error(`That code is not right. Check it with the control room.${role === 'volunteer' ? ' The control room code works only on the control room page.' : ''}`);
        if (c.includes('operation-not-allowed') || c.includes('admin-restricted') || c.includes('configuration-not-found')) throw new Error('Anonymous sign-in is not turned on in Firebase yet.');
        throw new Error('Could not connect. Check the internet and try again.');
      }
      save(whoKey, { ...who(), role });
      uidNow = auth.currentUser.uid;
      setStatus('connecting');
      beatOffUntil = 0;
      listen();
    },
    watch(roomId) { if (scope !== roomId) { scope = roomId; listenCounts(); beat(); } },
    work(roomId) { if (inRoom !== roomId) { inRoom = roomId; beat(); } },
    setValue(roomId, key, v, seenIds) {
      const room = this.room(roomId);
      putRoom(eventId(), roomId, { f: { [key]: setReg(room.f[key], v, who().name || 'Unknown', Date.now(), seenIds) }, n: {} });
      notify();
      pushSoon();
    },
    addNote(roomId, text) {
      const t = text.trim().slice(0, 500);
      if (!t) return;
      putRoom(eventId(), roomId, { f: {}, n: { [uid()]: { by: who().name || 'Unknown', at: Date.now(), t } } });
      notify();
      pushSoon();
    },
    saveSetup, settleSetup, loadSitePlan,
    exportText: () => makeBundle(setup, counts(), who().name || ''),
    importText(text) {
      const b = readBundle(text);
      const otherEvent = b.setup.event.id !== eventId();
      if (otherEvent) {
        // Volunteers receive the baseline this way. The control room must not lose its own event.
        if (page === 'control' && setup.rev > 0) throw new Error(`This file is for "${b.setup.event.name}", not the current event. Nothing was imported.`);
        useSetup(b.setup);
      } else if (b.setup.rev > setup.rev && !load(K.unsentSetup, null)) useSetup(b.setup);
      const before = countConflicts();
      let changed = 0;
      for (const [id, r] of Object.entries(b.counts)) {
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
