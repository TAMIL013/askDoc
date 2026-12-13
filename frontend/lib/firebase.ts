import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from "firebase/auth";
import type { User } from "./types";

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const firebaseConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId);

const auth = () => getAuth(getApps().length ? getApp() : initializeApp(config));

const toUser = (u: FirebaseUser): User => ({
  email: u.email ?? "",
  name: u.displayName ?? u.email ?? "",
  picture: u.photoURL ?? undefined,
});

export function watchUser(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth(), (u) => callback(u ? toUser(u) : null));
}

export async function signInWithGoogle() {
  await signInWithPopup(auth(), new GoogleAuthProvider());
}

export function signOutUser() {
  return signOut(auth());
}

export async function getIdToken() {
  return (await auth().currentUser?.getIdToken()) ?? null;
}
