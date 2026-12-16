# Firestore rules — Fernot access model

Rules file: `firestore.rules` (deploy manually after the app is live).

## Who can access `slips` / `slipLinks`

1. **Owner** — Firebase Auth user with `sign_in_provider == 'password'`  
   Create **exactly one** email/password account for the shop owner. Any password user is treated as owner (serverless; no hardcoded UID).

2. **Staff device** — Firebase Auth **anonymous** user that has a document `devices/{uid}`.

Everyone else is denied by default.

## Collections

| Path | Purpose |
|------|---------|
| `invites/{token}` | One-time-ish join tokens (32+ char). Staff may `get` a specific token (needed for `exists()` while creating a device). `list` is denied. Only the owner can create/delete. |
| `devices/{uid}` | Proof that an anonymous UID joined via a valid invite. Owner can list/delete (revocation). Staff can create their own doc only if the invite token exists. |

## Staff join flow

1. Owner generates a link → deletes previous invites → writes `invites/{token}` → link hash `#fernot-invite=` carries `{version:2,token,operators}`.
2. Staff opens link → anonymous sign-in → `get` invite → `create devices/{uid}` → local operator map saved → OperatorGate (name + PIN).

Regenerating the link invalidates **old invites for new devices**. Existing `devices/{uid}` keep working until the owner revokes them.
