import { getApps, initializeApp } from "firebase/app"
import {
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from "firebase/auth"
import { getFirestore } from "firebase/firestore"

const firebaseConfig = {
  apiKey: "AIzaSyAoXNNLvWIxd7cdrAmuJRYSC3eb0REfz40",
  authDomain: "fernot-29f03.firebaseapp.com",
  databaseURL: "https://fernot-29f03-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "fernot-29f03",
  storageBucket: "fernot-29f03.firebasestorage.app",
  messagingSenderId: "102639881575",
  appId: "1:102639881575:web:f35f35e3f04b5e429db3c2",
  measurementId: "G-XBKK110W25",
}

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig)

export const auth = getAuth(app)
export const db = getFirestore(app)

/** Persist the shared shop session on this device across browser restarts. */
export const authReady = typeof window === "undefined"
  ? Promise.resolve()
  : setPersistence(auth, browserLocalPersistence).catch(() => undefined)
