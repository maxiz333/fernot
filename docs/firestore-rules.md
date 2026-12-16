# Firestore rules — Fernot access model

Rules file: `firestore.rules` (deploy manually after the app is live).

## Who can access `slips` / `slipLinks`

1. **Owner** — Firebase Auth user with:
   - `request.auth.token.email == ownerEmail()`
   - **and** `request.auth.token.email_verified == true`  
   Set `ownerEmail()` at the top of `firestore.rules` to the real titolare email **before** deploy (placeholder: `REPLACE_WITH_OWNER_EMAIL@example.com`).  
   Sign-in is **email link (passwordless)**; any other verified email is **not** owner.

2. **Staff device** — Firebase Auth **anonymous** user that has a document `devices/{uid}`.

Everyone else is denied by default.

## Hardening (Firebase Console) — go-live checklist

Do these in order before relying on rules:

1. Authentication → Sign-in method: enable **Email/Password**, then enable its **Email link (passwordless sign-in)** option. Also enable **Anonymous**.
2. Authentication → Settings → **Authorized domains**: add `fernot.vercel.app` (and a Vercel preview domain if you want to test email links there).
3. In `firestore.rules`, replace `ownerEmail()` placeholder `REPLACE_WITH_OWNER_EMAIL@example.com` with the titolare email.
4. **Do not create a password user.** The first successful email-link sign-in creates the owner account.
5. **“Enable create (sign-up)”** (Authentication → Settings → User actions):  
   - First email-link sign-in **creates** the Auth user. Disabling create can block that first login.  
   - **Recommended:** leave create **enabled** and rely on the pinned `ownerEmail()` + `email_verified` in rules (only that email is owner).  
   - Alternative: complete one owner email-link login first, then disable create if you want.
6. Deploy the app (Vercel). UI: titolare = email link only; staff = invite link (no sign-up screen).
7. Owner device: Accesso titolare → email → apri il link → operatori → **Link di accesso dispositivi**.
8. Staff devices: open the invite link → OperatorGate.
9. Only after owner + staff devices are joined: `firebase deploy --only firestore:rules`.

## Collections

| Path | Purpose |
|------|---------|
| `invites/{token}` | Join tokens (32+ char). Staff may `get` a specific token (needed for `exists()` while creating a device). `list` is denied. Only the pinned owner can create/delete. |
| `devices/{uid}` | Proof that an anonymous UID joined via a valid invite. Owner can list/delete (revocation). Staff can create their own doc only if the invite token exists. |

## Staff join flow

1. Owner generates a link → deletes previous invites → writes `invites/{token}` → link hash `#fernot-invite=` carries `{version:2,token,operators}`.
2. Staff opens link → anonymous sign-in → `get` invite → `create devices/{uid}` → local operator map saved → OperatorGate (name + PIN).

Regenerating the link invalidates **old invites for new devices**. Existing `devices/{uid}` keep working until the owner revokes them.
