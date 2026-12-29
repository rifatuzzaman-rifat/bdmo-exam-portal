import test, { before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, getDocs, collection, serverTimestamp, updateDoc, query, where } from 'firebase/firestore';
let env;
const V = 'volunteer-code-1', C = 'control-code-1';
const as = (u) => (u ? env.authenticatedContext(u) : env.unauthenticatedContext()).firestore();
const join = (u, role, code) => setDoc(doc(as(u), 'members', u), { name: u, role, code });
const codes = (v) => env.withSecurityRulesDisabled((x) => setDoc(doc(x.firestore(), 'private/codes'), v));
const room = { json: '{}', by: 'x' };
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-bdmo-rules', firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 } });
});
after(() => env.cleanup());
test('nobody gets in before the codes are set', () => assertFails(join('a', 'volunteer', V)));
test('access rules', async () => {
  await codes({ volunteer: V, control: C });
  await assertFails(join('a', 'volunteer', 'wrong-code'));
  await assertFails(join('a', 'control', V));
  await assertFails(setDoc(doc(as('a'), 'members/b'), { name: 'b', role: 'volunteer', code: V }));
  await assertFails(getDoc(doc(as('a'), 'events/e/counts/r')));
  await assertFails(getDoc(doc(as(null), 'events/e/counts/r')));
  await assertSucceeds(join('v', 'volunteer', V));
  await assertSucceeds(join('c', 'control', C));
  for (const u of ['v', 'c']) {
    await assertFails(getDoc(doc(as(u), 'private/codes')));
    await assertFails(setDoc(doc(as(u), 'private/codes'), { volunteer: 'hacked-code' }));
    await assertFails(getDoc(doc(as(u), 'members/v')));
    await assertSucceeds(setDoc(doc(as(u), 'events/e/counts/r'), room));
    await assertSucceeds(getDocs(collection(as(u), 'events/e/counts')));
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
  const ask = (u, x = {}, id) => setDoc(ref(u, id), { uid: u, name: u, room: 'r', roomName: 'R', kind: 'papers', text: '', made: 1, state: 'open', by: '', replies: [], stateAt: serverTimestamp(), ...x });
  await assertSucceeds(getDoc(ref('v')));
  await assertSucceeds(ask('v'));
  for (const bad of [{ uid: 'w' }, { kind: 'x' }, { text: 'x'.repeat(301) }, { state: 'resolved' }, { extra: 1 }, { replies: [1] }]) await assertFails(ask('v', bad, 'h2'));
  await assertFails(ask('stranger', {}, 'h3'));
  await assertFails(getDoc(ref('w')));
  await assertFails(getDocs(collection(as('w'), 'events/e/help')));
  await assertSucceeds(getDocs(query(collection(as('v'), 'events/e/help'), where('uid', '==', 'v'))));
  await assertFails(getDocs(query(collection(as('w'), 'events/e/help'), where('uid', '==', 'v'))));
  await assertSucceeds(getDocs(collection(as('c'), 'events/e/help')));
  const now = { stateAt: serverTimestamp() };
  await assertFails(updateDoc(ref('v'), { state: 'coming', ...now }));
  await assertFails(updateDoc(ref('w'), { state: 'cancelled', ...now }));
  await assertFails(updateDoc(ref('c'), { text: 'changed', state: 'seen', ...now }));
  await assertSucceeds(updateDoc(ref('c'), { state: 'coming', by: 'c', replies: [{ t: 'ok', by: 'c', at: 1 }], ...now }));
  await assertSucceeds(updateDoc(ref('v'), { state: 'cancelled', ...now }));
  await assertSucceeds(updateDoc(ref('c'), { state: 'resolved', by: 'c', ...now }));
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
