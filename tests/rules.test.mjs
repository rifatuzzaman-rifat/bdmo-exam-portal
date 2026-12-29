import test, { before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, deleteDoc, getDocs, collection } from 'firebase/firestore';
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
