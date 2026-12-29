export { initializeApp, deleteApp } from 'firebase/app';
export {
  getAuth, signInAnonymously, connectAuthEmulator, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, sendPasswordResetEmail, signOut
} from 'firebase/auth';
export {
  initializeFirestore, connectFirestoreEmulator, doc, collection, getDoc, getDocs, setDoc,
  onSnapshot, query, where, orderBy, limit, runTransaction, serverTimestamp
} from 'firebase/firestore';
