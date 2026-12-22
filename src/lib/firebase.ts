import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';


// Existing Firebase project configuration shared with JewelryAR (Android)
export const firebaseConfig = {
  apiKey: 'AIzaSyCp1acyjkf3M7TdwHsKJ7nKdG3fSmE_b_o',
  authDomain: 'gen-lang-client-0652187820.firebaseapp.com',
  projectId: 'gen-lang-client-0652187820',
  storageBucket: 'gen-lang-client-0652187820.firebasestorage.app',
  messagingSenderId: '2797237482',
  appId: '1:2797237482:web:754c06f83bb880d12a5393',
};

export const firebaseApp = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

// Firebase Authentication with Google provider
export const auth = getAuth(firebaseApp);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
