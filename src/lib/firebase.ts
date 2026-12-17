import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

// Existing Firebase project configuration shared with JewelryAR (Android)
export const firebaseConfig = {
  apiKey: 'AIzaSyCp1acyjkf3M7TdwHsKJ7nKdG3fSmE_b_o',
  authDomain: 'gen-lang-client-0652187820.firebaseapp.com',
  projectId: 'gen-lang-client-0652187820',
  storageBucket: 'gen-lang-client-0652187820.firebasestorage.app',
  messagingSenderId: '2797237482',
  appId: '1:2797237482:web:754c06f83bb880d12a5393',
};

export const FIRESTORE_DATABASE_ID =
  'ai-studio-android-jewelrya-306122b8-edb2-43b0-a326-321bbdd88383';

export const firebaseApp = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

// Named Firestore database shared with JewelryAR Android app
export const db = getFirestore(firebaseApp, FIRESTORE_DATABASE_ID);

// Firebase Authentication with Google provider
export const auth = getAuth(firebaseApp);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
