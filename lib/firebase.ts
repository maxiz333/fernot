import { getApps, initializeApp } from "firebase/app"
import { getFirestore } from "firebase/firestore"
const app = getApps()[0] ?? initializeApp({ apiKey: "preview-only", projectId: "fernot-preview-only" })
export const db = getFirestore(app)
