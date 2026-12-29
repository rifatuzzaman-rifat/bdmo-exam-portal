export { initializeApp } from 'firebase/app';
export { getAuth, signInAnonymously, connectAuthEmulator } from 'firebase/auth';
export {
  initializeFirestore, connectFirestoreEmulator, doc, collection, getDoc, setDoc,
  onSnapshot, query, where, runTransaction, serverTimestamp
} from 'firebase/firestore';
