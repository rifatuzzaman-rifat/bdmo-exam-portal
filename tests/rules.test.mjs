import test, { before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, getDocs, collection, serverTimestamp, updateDoc, query, where } from 'firebase/firestore';
let env;
const V = 'volunteer-code-1', C = 'control-code-1';
const as = (u) => (u ? env.authenticatedContext(u) : env.unauthenticatedContext()).firestore();
const ask = (u, role, code, x = {}) => setDoc(doc(as(u), 'members', u), { name: u, role, code, state: 'waiting', ...x });
const join = async (u, role, code) => {
  await ask(u, role, code);
  await env.withSecurityRulesDisabled((x) => updateDoc(doc(x.firestore(), 'members', u), { state: 'approved' }));
};
const codes = (v) => env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), 'private/codes'), v));
const room = { json: '{}', by: 'x' };
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-bdmo-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env.cleanup());
test('nobody gets in before the codes are set', () => assertFails(join('a', 'volunteer', V)));
const give = (u, id = 'r') => env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), 'assign', id), { uid: u, name: u }));
test('access rules', async () => {
  await codes({ volunteer: V, control: C });
  await assertFails(join('a', 'volunteer', 'wrong-code'));
  await assertFails(join('a', 'control', V));
  await assertFails(setDoc(doc(as('a'), 'members/b'), { name: 'b', role: 'volunteer', code: V }));
  await assertFails(getDoc(doc(as('a'), 'events/e/counts/r')));
  await assertFails(getDoc(doc(as(null), 'events/e/counts/r')));
  await assertSucceeds(join('v', 'volunteer', V));
  await assertSucceeds(join('c', 'control', C));
  await give('v');
  for (const u of ['v', 'c']) {
    await assertFails(getDoc(doc(as(u), 'private/codes')));
    await assertFails(setDoc(doc(as(u), 'private/codes'), { volunteer: 'hacked-code' }));
    await assertFails(getDoc(doc(as(u), 'members', u === 'v' ? 'c' : 'v')));
    await assertSucceeds(setDoc(doc(as(u), 'events/e/counts/r'), room));
    await (u.startsWith('c') ? assertSucceeds : assertFails)(getDocs(collection(as(u), 'events/e/counts'))); // the whole list has the winners
    await assertFails(deleteDoc(doc(as(u), 'events/e/counts/r')));
    await assertFails(setDoc(doc(as(u), 'events/e/counts/r'), { ...room, extra: 1 }));
  }
  await assertFails(setDoc(doc(as('v'), 'portal/current'), { json: '{}', rev: 1 }));
  await assertSucceeds(setDoc(doc(as('c'), 'portal/current'), { json: '{}', rev: 1 }));
  await assertFails(setDoc(doc(as('c'), 'portal/current'), { json: '{}', rev: 1 }));
  await assertSucceeds(getDoc(doc(as('v'), 'portal/current')));
});
test('who is working', async () => {
  const mine = (u, id = u, x = {}) => setDoc(doc(as(u), 'events/e/presence', id), { name: u, room: 'r', state: 'here', at: serverTimestamp(), ...x });
  await assertSucceeds(mine('v'));
  await assertFails(mine('v', 'c'));
  await assertFails(mine('nobody'));
  await assertFails(mine('v', 'v', { at: new Date(2030, 1) }));
  await assertFails(mine('v', 'v', { state: 'x' }));
  await assertFails(mine('v', 'v', { phone: '1' }));
  await assertFails(getDocs(collection(as('v'), 'events/e/presence')));
  await assertSucceeds(getDocs(collection(as('c'), 'events/e/presence')));
});
test('help requests', async () => {
  await assertSucceeds(join('w', 'volunteer', V));
  const ref = (u, id = 'h1') => doc(as(u), 'events/e/help', id);
  const request = (u, x = {}, id) => setDoc(ref(u, id), { uid: u, name: u, room: 'r', roomName: 'R', kind: 'papers', text: '', made: 1, state: 'open', by: '', replies: [], stateAt: serverTimestamp(), ...x });
  await assertSucceeds(getDoc(ref('v')));
  await assertSucceeds(request('v'));
  for (const bad of [{ uid: 'w' }, { kind: 'x' }, { text: 'x'.repeat(301) }, { state: 'resolved' }, { extra: 1 }, { replies: [1] }]) await assertFails(request('v', bad, 'h2'));
  await assertFails(request('stranger', {}, 'h3'));
  await assertSucceeds(getDoc(ref('w'))); await assertSucceeds(getDocs(collection(as('w'), 'events/e/help')));
  await assertFails(getDoc(ref('stranger'))); await assertFails(getDocs(collection(as('stranger'), 'events/e/help'))); await assertFails(getDocs(collection(as(null), 'events/e/help')));
  await assertSucceeds(getDocs(query(collection(as('v'), 'events/e/help'), where('uid', '==', 'v'))));
  await assertSucceeds(getDocs(collection(as('c'), 'events/e/help')));
  const now = { stateAt: serverTimestamp() };
  for (const u of ['v', 'w']) for (const state of ['seen', 'coming', 'resolved']) { await assertFails(updateDoc(ref(u), { state, ...now })); await assertFails(updateDoc(ref(u), { state, by: u, replies: [{ t: 'x', by: u, at: 1 }], ...now })); }
  await assertFails(updateDoc(ref('w'), { state: 'cancelled', ...now }));
  // Everyone can add one reply at the end, and change nothing else
  const r1 = { t: 'I have 5', by: 'w', at: 1 }, r2 = { t: 'Thanks', by: 'v', at: 2 };
  await assertFails(updateDoc(ref('stranger'), { replies: [r1] }));
  for (const bad of [[], [r1, r2], [{ ...r1, t: '' }], [{ ...r1, t: 'x'.repeat(301) }], [{ ...r1, extra: 1 }], [{ t: 'x' }], ['x'], 'x']) await assertFails(updateDoc(ref('w'), { replies: bad }));
  await assertFails(updateDoc(ref('w'), { replies: [r1], text: 'changed' }));
  await assertSucceeds(updateDoc(ref('w'), { replies: [r1] })); await assertSucceeds(updateDoc(ref('v'), { replies: [r1, r2] }));
  for (const bad of [[r1], [r2, r1], [r1, { ...r2, t: 'changed' }], [{ ...r1, t: 'changed' }, r2, r1], [r1, r2, r1, r1]]) await assertFails(updateDoc(ref('w'), { replies: bad }));
  await assertFails(updateDoc(ref('c'), { text: 'changed', state: 'seen', ...now }));
  await assertSucceeds(updateDoc(ref('c'), { state: 'coming', by: 'c', replies: [{ t: 'ok', by: 'c', at: 1 }], ...now }));
  await assertSucceeds(updateDoc(ref('v'), { state: 'cancelled', ...now }));
  await assertSucceeds(updateDoc(ref('c'), { state: 'resolved', by: 'c', ...now }));
  await assertFails(updateDoc(ref('w'), { replies: [{ t: 'ok', by: 'c', at: 1 }, r1] })); // finished
  await assertFails(updateDoc(ref('v'), { state: 'cancelled', ...now }));
});
test('changing a code shuts out people with the old one', async () => {
  await codes({ volunteer: 'brand-new-code', control: C });
  await assertFails(getDoc(doc(as('v'), 'events/e/counts/r')));
  await assertFails(setDoc(doc(as('v'), 'events/e/counts/r'), room));
  await assertSucceeds(getDoc(doc(as('c'), 'events/e/counts/r')));
});
test('codes shorter than 8 characters never work', async () => {
  await codes({ volunteer: 'short', control: C });
  await assertFails(join('z', 'volunteer', 'short'));
});

// ----- superadmin -----
const by = (u) => env.authenticatedContext(u, { firebase: { sign_in_provider: 'password' }, email: `${u}@example.com` }).firestore();
const put = (path, v) => env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), path), v));
const now = () => ({ at: serverTimestamp() });
const state = (x = {}) => ({ planLocked: true, frozen: '', message: {}, by: 's', ...now(), ...x });
const entry = (uid, x = {}) => ({ kind: 'counts', uid, name: uid, event: 'e', room: 'r', text: 't', ...now(), ...x });
test('an account alone gives nothing: superadmins go by user ID, not by email', async () => {
  await codes({ volunteer: V, control: C });
  await assertSucceeds(join('v', 'volunteer', V)); await assertSucceeds(join('c', 'control', C));
  // Somebody registers the superadmin's address first. The address is right but the user ID is not.
  await put('admins/first', { name: 'First' });
  const fake = env.authenticatedContext('fake', { firebase: { sign_in_provider: 'password' }, email: 'first@example.com', email_verified: false }).firestore();
  await assertFails(getDoc(doc(fake, 'private/codes')));
  await assertFails(getDoc(doc(fake, 'portal/current')));
  await assertFails(setDoc(doc(fake, 'admins/fake'), { name: 'x', email: 'first@example.com', addedBy: 'fake', ...now() }));
  await assertFails(setDoc(doc(fake, 'portal/state'), state()));
  // The right ID with a sign-in that is not a password does not count either.
  await assertFails(getDoc(doc(as('first'), 'private/codes')));
  for (const u of ['v', 'c']) for (const p of ['portal/state', 'admins/v', 'admins/c', 'private/codes']) await assertFails(setDoc(doc(as(u), p), p === 'portal/state' ? state() : { volunteer: 'aaaaaaaa', control: 'bbbbbbbb' }));
  await assertFails(getDocs(collection(as('c'), 'admins'))); await assertFails(getDocs(collection(as('c'), 'members')));
});
test('only the first superadmin adds and removes others', async () => {
  const add = (u, id, x = {}) => setDoc(doc(by(u), 'admins', id), { name: id, email: `${id}@example.com`, addedBy: u, ...now(), ...x });
  await assertFails(add('first', 'second', { addedBy: 'someone' }));
  await assertSucceeds(add('first', 'second'));
  await assertSucceeds(getDocs(collection(by('second'), 'admins')));
  await assertFails(add('second', 'third'));
  await assertFails(deleteDoc(doc(by('second'), 'admins/first'))); await assertFails(deleteDoc(doc(by('second'), 'admins/second')));
  await assertFails(deleteDoc(doc(by('first'), 'admins/first')));
  await assertFails(updateDoc(doc(by('second'), 'admins/second'), { name: 'x' }));
  await assertSucceeds(getDoc(doc(by('second'), 'private/codes')));
  await assertSucceeds(deleteDoc(doc(by('first'), 'admins/second')));
  await assertFails(getDoc(doc(by('second'), 'private/codes')));
});
test('codes', async () => {
  const set = (v, u = 'first') => setDoc(doc(by(u), 'private/codes'), v);
  await assertFails(set({ volunteer: 'short', control: C })); await assertFails(set({ volunteer: C, control: C })); await assertFails(set({ volunteer: V }));
  await assertSucceeds(set({ volunteer: V, control: C }));
});
test('seat plan lock', async () => {
  let rev = 10;
  const save = (db) => setDoc(doc(db, 'portal/current'), { json: '{}', rev: ++rev, ...now() });
  await assertSucceeds(save(as('c'))); // no portal/state yet
  await assertSucceeds(setDoc(doc(by('first'), 'portal/state'), state()));
  await assertFails(save(as('c'))); await assertFails(save(as('v'))); await assertSucceeds(save(by('first')));
  await assertSucceeds(getDoc(doc(as('v'), 'portal/state'))); await assertFails(getDoc(doc(as('stranger'), 'portal/state')));
  await assertSucceeds(setDoc(doc(by('first'), 'portal/state'), state({ planLocked: false })));
  await assertSucceeds(save(as('c')));
  await assertFails(setDoc(doc(by('first'), 'portal/state'), state({ message: { text: 'x'.repeat(301) } })));
});
test('locked counts', async () => {
  const count = (db, e = 'e') => setDoc(doc(db, `events/${e}/counts/r`), room);
  await assertSucceeds(count(as('v')));
  await assertSucceeds(setDoc(doc(by('first'), 'portal/state'), state({ frozen: 'e' })));
  for (const db of [as('v'), as('c'), by('first')]) { await assertFails(count(db)); await assertSucceeds(getDoc(doc(db, 'events/e/counts/r'))); }
  await assertSucceeds(count(as('v'), 'other'));
  await assertSucceeds(setDoc(doc(by('first'), 'portal/state'), state()));
  await assertSucceeds(count(as('v'))); await assertSucceeds(count(by('first')));
});
test('removing a person', async () => {
  const member = (db) => doc(db, 'members/v');
  await assertFails(updateDoc(member(as('c')), { role: 'removed' }));
  await assertFails(updateDoc(member(by('first')), { role: 'control' })); await assertFails(updateDoc(member(by('first')), { role: 'removed', code: C }));
  await assertFails(deleteDoc(member(by('first'))));
  await assertSucceeds(updateDoc(member(by('first')), { role: 'removed', ...now() }));
  await assertFails(getDoc(doc(as('v'), 'portal/current'))); await assertFails(setDoc(doc(as('v'), 'events/e/counts/r'), room));
  await assertFails(join('v', 'volunteer', V)); await assertSucceeds(getDoc(member(as('v'))));
  await assertFails(deleteDoc(member(as('v'))));
  await assertSucceeds(deleteDoc(member(by('first')))); await assertSucceeds(join('v', 'volunteer', V));
});
test('the log cannot be read by others, forged or changed', async () => {
  const log = (db, id, v) => setDoc(doc(db, 'log', id), v);
  await assertSucceeds(log(as('v'), 'l1', entry('v'))); await assertSucceeds(log(by('first'), 'l2', entry('first', { kind: 'codes' })));
  await assertFails(log(as('v'), 'l3', entry('c'))); await assertFails(log(as('v'), 'l3', entry('v', { kind: 'codes' })));
  await assertFails(log(as('v'), 'l3', entry('v', { at: new Date(2030, 1) }))); await assertFails(log(as('v'), 'l3', entry('v', { text: 'x'.repeat(3001) })));
  await assertFails(log(as('stranger'), 'l3', entry('stranger')));
  await assertFails(getDocs(collection(as('c'), 'log'))); await assertSucceeds(getDocs(collection(by('first'), 'log')));
  for (const db of [as('v'), by('first')]) { await assertFails(updateDoc(doc(db, 'log/l1'), { text: 'x' })); await assertFails(deleteDoc(doc(db, 'log/l1'))); }
});
test('a right code opens nothing until somebody approves', async () => {
  const me = (db, id) => doc(db, 'members', id), say = (db, id, state, x = {}) => updateDoc(me(db, id), { state, okBy: 'x', okAt: serverTimestamp(), ...x });
  const closed = async (u) => {
    for (const p of ['portal/current', 'events/e/counts/r', 'portal/state']) await assertFails(getDoc(doc(as(u), p)));
    await assertFails(setDoc(doc(as(u), 'events/e/counts/r'), room));
    await assertFails(setDoc(doc(as(u), 'events/e/presence', u), { name: u, room: 'r', state: 'here', at: serverTimestamp() }));
  };
  // The page from before approvals, and people who approve themselves
  await assertFails(setDoc(me(as('n1'), 'n1'), { name: 'n1', role: 'volunteer', code: V }));
  await assertFails(ask('n1', 'volunteer', V, { state: 'approved' })); await assertFails(ask('n1', 'volunteer', V, { okBy: 'me' }));
  await assertFails(ask('n1', 'volunteer', 'wrong-code'));
  await assertSucceeds(ask('n1', 'volunteer', V)); await assertSucceeds(ask('n2', 'control', C)); await closed('n1'); await closed('n2');
  for (const u of ['n1', 'n2', 'v', 'stranger']) await assertFails(say(as(u), 'n1', 'approved'));
  await assertFails(ask('n1', 'volunteer', V, { state: 'approved' }));
  await assertSucceeds(getDoc(me(as('n1'), 'n1'))); await assertFails(getDoc(me(as('n1'), 'n2')));
  // Who may see the list
  const list = (db, state = 'waiting') => getDocs(query(collection(db, 'members'), where('state', '==', state)));
  await assertSucceeds(list(as('c'))); await assertSucceeds(list(by('first'))); await assertFails(list(as('c'), 'approved')); await assertFails(list(as('c'), 'declined'));
  const helpers = (db) => getDocs(query(collection(db, 'members'), where('state', '==', 'approved'), where('role', '==', 'volunteer')));
  await assertSucceeds(helpers(as('c'))); await assertFails(helpers(as('v')));
  for (const u of ['v', 'n1', 'n2']) await assertFails(list(as(u)));
  // Only the answer can be written
  await assertFails(say(as('c'), 'n1', 'approved', { role: 'control' })); await assertFails(say(as('c'), 'n1', 'approved', { code: C })); await assertFails(say(as('c'), 'n1', 'boss'));
  await assertFails(say(as('c'), 'n1', 'approved', { okAt: new Date(2030, 1) }));
  await assertSucceeds(say(as('c'), 'n1', 'approved')); await assertSucceeds(getDoc(doc(as('n1'), 'portal/current')));
  await assertFails(say(as('c'), 'n1', 'declined')); // only a superadmin takes somebody out again
  await assertSucceeds(say(as('c'), 'n2', 'declined')); await closed('n2'); await assertFails(ask('n2', 'control', C, { state: 'approved' }));
  await assertSucceeds(ask('n2', 'control', C)); await assertSucceeds(say(by('first'), 'n2', 'approved')); await assertSucceeds(list(as('n2')));
  // A new name keeps the approval, another role does not
  await assertSucceeds(ask('n1', 'volunteer', V, { state: 'approved', name: 'New name' }));
  await assertFails(ask('n1', 'control', C, { state: 'approved' })); await assertSucceeds(ask('n1', 'control', C)); await closed('n1');
  // A new code needs a new approval
  await codes({ volunteer: V, control: 'control-code-2' }); await closed('n2');
  await assertFails(ask('n2', 'control', 'control-code-2', { state: 'approved' })); await assertSucceeds(ask('n2', 'control', 'control-code-2')); await closed('n2');
  await codes({ volunteer: V, control: C });
  const log = (db, u, id) => setDoc(doc(db, 'log', id), entry(u, { kind: 'approve' }));
  await assertSucceeds(log(as('c'), 'c', 'a1')); await assertFails(log(as('v'), 'v', 'a2'));
});
test('a volunteer changes only the rooms assigned to them', async () => {
  await join('p1', 'volunteer', V); await join('p2', 'volunteer', V); await join('c', 'control', C);
  const count = (u, id) => setDoc(doc(as(u), 'events/e/counts', id), room);
  const set = (db, id, uid, x = {}) => setDoc(doc(db, 'assign', id), { uid, name: uid, by: 'c', at: serverTimestamp(), ...x });
  await assertFails(count('p1', 's1')); await assertSucceeds(count('c', 's1'));
  await assertFails(set(as('p1'), 's1', 'p1')); await assertFails(set(as('stranger'), 's1', 'stranger'));
  await assertFails(set(as('c'), 's1', 'p1', { extra: 1 })); await assertFails(set(as('c'), 's1', 'p1', { at: new Date(2030, 1) })); await assertFails(set(as('c'), 's1', 5));
  await assertSucceeds(set(as('c'), 's1', 'p1'));
  await assertSucceeds(count('p1', 's1')); await assertFails(count('p2', 's1')); await assertFails(count('p1', 's2')); await assertFails(count('p1', 's1~in'));
  await assertSucceeds(getDoc(doc(as('p2'), 'events/e/counts/s1'))); await assertSucceeds(getDocs(collection(as('p2'), 'assign'))); await assertFails(getDocs(collection(as('stranger'), 'assign')));
  await assertSucceeds(set(by('first'), 's1', 'p2')); await assertFails(count('p1', 's1')); await assertSucceeds(count('p2', 's1'));
  await assertSucceeds(set(as('c'), 's1', '')); await assertFails(count('p2', 's1')); await assertSucceeds(count('c', 's1'));
  await assertFails(deleteDoc(doc(as('c'), 'assign/s1')));
  await assertSucceeds(setDoc(doc(as('c'), 'log/s1'), entry('c', { kind: 'assign' }))); await assertFails(setDoc(doc(as('p1'), 'log/s2'), entry('p1', { kind: 'assign' })));
});
test('script checking and winners are closed to volunteers, also in their own words', async () => {
  await join('p1', 'volunteer', V); await join('c', 'control', C);
  for (const id of ['J~marks', 'J~prizes']) {
    const at = (db) => doc(db, 'events/e/counts', id);
    await assertSucceeds(setDoc(at(as('c')), room)); await assertSucceeds(getDoc(at(as('c')))); await assertSucceeds(getDoc(at(by('first'))));
    await assertFails(getDoc(at(as('p1')))); await assertFails(setDoc(at(as('p1')), room)); await assertFails(getDoc(at(as('stranger'))));
  }
  await assertFails(getDocs(collection(as('p1'), 'events/e/counts'))); await assertSucceeds(getDocs(collection(as('c'), 'events/e/counts')));
  await assertSucceeds(getDoc(doc(as('p1'), 'events/e/counts/s1'))); await assertSucceeds(getDoc(doc(as('p1'), 'events/e/counts/s1~in')));
  await assertSucceeds(getDoc(doc(as('c'), 'private/marking'))); await assertSucceeds(getDoc(doc(by('first'), 'private/marking'))); await assertFails(getDoc(doc(as('p1'), 'private/marking'))); await assertFails(setDoc(doc(as('c'), 'private/marking'), { a: 1 })); await assertFails(getDoc(doc(as('c'), 'private/codes')));
});
