# Firestore rules — Fernot access model

Rules file: `firestore.rules` (deploy manually after the app is live).

## Who can access `slips` / `slipLinks`

1. **Owner** — Firebase Auth user with:
   - `sign_in_provider == 'password'`
   - **and** `request.auth.token.email == ownerEmail()`  
   Set `ownerEmail()` at the top of `firestore.rules` to the real titolare email **before** deploy (placeholder: `REPLACE_WITH_OWNER_EMAIL@example.com`).  
   Any other password account is **not** owner.

2. **Staff device** — Firebase Auth **anonymous** user that has a document `devices/{uid}`.

Everyone else is denied by default.

## Hardening (Firebase Console) — go-live checklist

Do these in order before relying on rules:

1. Authentication → Sign-in method: enable **Email/Password** and **Anonymous**.
2. Authentication → Users: create the **single** owner account (email + password).
3. In `firestore.rules`, replace `ownerEmail()` placeholder `REPLACE_WITH_OWNER_EMAIL@example.com` with that exact email.
4. Authentication → Settings → User actions: **disable “Enable create (sign-up)”** for email/password  
   (so strangers cannot call `createUserWithEmailAndPassword` with the public API key).  
   Leave Anonymous create enabled for staff invite join.
5. Deploy the app (Vercel). The UI offers **login only** — no sign-up screen.
6. Owner device: Accesso titolare → operators → **Link di accesso dispositivi**.
7. Staff devices: open the invite link → OperatorGate.
8. Only after owner + staff devices are joined: `firebase deploy --only firestore:rules`.

## Collections

| Path | Purpose |
|------|---------|
| `invites/{token}` | Join tokens (32+ char). Staff may `get` a specific token (needed for `exists()` while creating a device). `list` is denied. Only the pinned owner can create/delete. |
| `devices/{uid}` | Proof that an anonymous UID joined via a valid invite. Owner can list/delete (revocation). Staff can create their own doc only if the invite token exists. |

## Staff join flow

1. Owner generates a link → deletes previous invites → writes `invites/{token}` → link hash `#fernot-invite=` carries `{version:2,token,operators}`.
2. Staff opens link → anonymous sign-in → `get` invite → `create devices/{uid}` → local operator map saved → OperatorGate (name + PIN).

Regenerating the link invalidates **old invites for new devices**. Existing `devices/{uid}` keep working until the owner revokes them.
