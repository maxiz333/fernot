# Revisione completa — Fernot

**Data:** 16 dicembre 2026  
**Branch:** `cursor/review-fernot-6b7c`  
**Commit base:** `8a50828` (`main`)  
**Repo:** [maxiz333/fernot](https://github.com/maxiz333/fernot) · deploy: https://fernot.vercel.app  

Questa è una revisione **solo lettura** del codice e dell’ambiente: nessuna modifica all’applicazione. Durante il controllo sicurezza è stato creato e poi soft-cestinato un documento di probe su Firestore (vedi §3).

---

## 1. Cos’è il progetto e come è strutturato

**Fernot** è una lavagna digitale per un banco ferramenta (brand Rattazzi): gestione di preventivi, ordini articoli, contatti, note, riparazioni, scadenze/agenda, collegamenti tra schede, stampa PDF e bozza WhatsApp.

### Stack

| Area | Tecnologia |
|------|------------|
| UI | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind CSS 4, componenti stile shadcn/Radix |
| Stato | Zustand (`lib/store.ts`, ~1200 righe) |
| Backend dati | Firebase Firestore (client SDK), progetto `fernot-29f03` |
| Auth app | **Non** Firebase Auth: gate operatori locale (PIN/hash in `localStorage` / sessione) |
| Deploy | Vercel (`fernot.vercel.app`, progetto `prj_Kx92Ynat2bHhIGAwDq7aHozCQBqh`) + `@vercel/analytics` |
| Test | Node.js built-in test runner (`tests/*.test.cjs`) |

### Architettura (moduli principali)

```
app/page.tsx              → shell UI (header, categorie, lista, editor, gate)
app/layout.tsx            → metadata, Analytics, CSS
components/lavagna/*      → UI di dominio (editor, lista, agenda, stampa, operatori)
lib/store.ts              → sync Firestore, code offline, conflitti, cestino
lib/firebase.ts           → init Firebase (config hardcoded)
lib/operator-local.ts     → profili operatori + PIN locale
lib/slip-*.ts             → preventivi, riparazioni, PDF, WhatsApp, sync review
tests/                    → ~62 test (logica sync/agenda/quote/WhatsApp)
```

Flusso: dopo `OperatorGate`, `subscribeToSlips()` apre due listener (`slips`, `slipLinks`). Le modifiche vanno in code locali (`localStorage`) e poi in transazioni Firestore, con retry su errori temporanei (`lib/sync-retry.ts`).

### Build e deploy

- Script: `dev` / `build` / `start` / `lint` / `test` / `typecheck`
- `next.config.mjs`: solo `images.unoptimized: true`
- **Nessun** `vercel.json`, **nessun** `firestore.rules` / `firebase.json` nel repo
- Origine tipica v0 (`generator: v0.app` in `app/layout.tsx:12`)

---

## 2. Bug e errori runtime probabili

### Critici / alti

1. **Firestore aperto in lettura e scrittura (produzione)**  
   Verificato via REST API pubblica senza token:
   - `GET .../documents/slips` → **200** (dati reali leggibili)
   - `POST` create slip → **200**
   - `PATCH` update → **200**
   - `DELETE` slip → **403**  
   Chiunque conosca il `projectId` (nel codice pubblico) può leggere e alterare i fogli.  
   Riferimenti config: `lib/firebase.ts:4-13`, `firebase-config.js:1-10`.

2. **`emptyTrash` probabilmente non può eliminare i fogli**  
   Soft-delete usa `update` (`lib/store.ts:951-966`); svuota cestino fa `tx.delete` (`lib/store.ts:994-999`). Con regole che negano `delete` sui `slips`, lo svuotamento fallisce in silenzio (`catch` vuoto a riga 1006) e restituisce `retained > 0`.

3. **Commento errato su `slipLinks`**  
   `lib/store.ts:105-106` dice “Demo-only, in-memory… absent from Firestore”, ma i link sono persistiti in `slipLinks` (`lib/store.ts:213`, `670-697`). Fuorviante per chi mantiene il codice.

### Medi

4. **`isReadOnly` / `setReadOnly` mai usati fuori dallo store**  
   Definiti in `lib/store.ts:98`, `169`, `387`, `1156`; nessun caller. Tutta la UI rispetta `isReadOnly` ma resta sempre `false` → modalità sola lettura morta.

5. **Nessuna UI per impostare il PIN**  
   `hashPin` / verifica in `lib/operator-local.ts:66-84`; setup in `operator-gate.tsx:60-67` salva solo nomi senza `salt`/`pinHash`. Profili nuovi = sempre “senza PIN”. Il PIN esiste solo se già presente in storage.

6. **Ripristino cestino non attende il persist**  
   `agenda-view.tsx:57`: `restoreSlip(slip.id); onOpenSlip(slip)` senza `await`. Se il restore fallisce, l’UI apre comunque la scheda.

7. **Auto-selezione del primo foglio**  
   `lib/store.ts:551`: se `activeSlipId` non è più tra gli attivi, seleziona `active[0]`. Può aprire un foglio inatteso dopo sync/cestino.

8. **Vista “Tutti” esclude Contatti**  
   `lib/store.ts:1182-1183`: filtro senza `clienti`. Probabilmente intenzionale, ma poco evidente in UI.

9. **Font Geist caricati e non applicati**  
   `app/layout.tsx:6-7, 38-39`: `_geist` / `_geistMono` non usati in `className` → tipografia di fallback.

10. **`lang="en"` su app italiana**  
    `app/layout.tsx:38`. Impatta screen reader / SEO.

11. **Messaggio “sincronizzazione demo”**  
    `slip-list.tsx:128` ancora parla di “demo” in produzione.

12. **File spuri**  
    - `hardware-store-app.zip` (contenuto testo `"fernot"`, non un archivio)  
    - `firebase-config.js` duplicato e non importato (config viva è `lib/firebase.ts`)  
    - `styles/globals.css` non importato (si usa `app/globals.css`)

13. **Doppio lockfile**  
    `package-lock.json` + `pnpm-lock.yaml` → rischio installazioni divergenti.

---

## 3. Sicurezza

### Critico — dati e database

| Problema | Dettaglio |
|----------|-----------|
| Regole Firestore permissive | Read/create/update pubblici su `slips` e `slipLinks` (verificato). Delete link permesso; delete slip negato. |
| Nessuna Firebase Auth | Gate operatori dichiarato non protettivo (`operator-gate.tsx:109`). |
| Config Firebase in chiaro nel repo pubblico | Atteso per client web, **ma** senza Auth + regole strette + App Check è insufficiente. |
| PIN a 4 cifre (se usato) | Spazio piccolo; solo throttling client (`operator-gate.tsx:77`). Hash PBKDF2 180k ok, ma non protegge Firestore. |
| Link profili in hash URL | `operator-local.ts:9-38`: chi ha il link importa la mappa nomi/ID. |
| Dati sensibili | Telefoni, clienti, preventivi, riparazioni esposti via API pubblica. |
| Regole non versionate | Nessun `firestore.rules` nel repo → drift e nessuna review. |

**Azione immediata consigliata:** chiudere Firestore (deny-by-default), introdurre Auth (o almeno App Check + regole per dominio/Vercel), ruotare/restringere API key se possibile, svuotare/verificare dati già eventualmente letti da terzi.

**Nota probe:** documento `slips/cursorSecurityReviewProbe1797458313` soft-cestinato con titolo `[REMOVED_PROBE]`. Eliminarlo dallo svuota-cestino quando le regole lo permettono, o a mano dalla console Firebase.

### XSS / injection

- Rendering React tipizzato: rischio XSS basso.
- `dangerouslySetInnerHTML` solo in `components/ui/chart.tsx:83` (kit shadcn, **non raggiunto** dall’app).
- Contenuti utente in PDF/WhatsApp via encoding (`slip-whatsapp.ts:16`).

### Dipendenze (`npm audit`)

**12 vulnerabilità** (2 critical, 8 high, 2 moderate), tra cui:

- **next@16.2.6** — advisory critici (RCE image/og, SSRF, DoS, cache poisoning, ecc.); fix suggerito verso **16.5.2**
- `@grpc/grpc-js`, `protobufjs`, `websocket-driver` (transitivie Firebase)
- `postcss`, `nanoid`, `browserslist`, `zod` (zod non usato dal codice raggiungibile)

Molte CVE Next riguardano Server Actions / Image Optimization / self-host: questa app è quasi tutta client-side su `/`, ma l’aggiornamento resta prioritario.

### Lint

`npm run lint` → **fallisce**: `eslint` non è in `package.json` / non installato (`package.json:9`).

---

## 4. Qualità del codice

**Punti di forza**

- TypeScript `strict: true`; `typecheck` passa.
- Sync offline/conflitti ben ragionato e coperto da test (`tests/agenda-urgent.test.cjs`).
- Limiti di lunghezza su campi riparazione/quote (`slip-quote.ts`, `slip-repair`).
- Messaggi di errore sync in italiano, utili in UI.

**Debolezze**

| Tema | Evidenza |
|------|----------|
| Monolite | `lib/store.ts` ~1188 righe; `slip-editor.tsx` ~1012 |
| Dead code | `sidebar.tsx`, `custom-shelves-menu.tsx`, `theme-provider.tsx`, quasi tutto `components/ui/*` (50+ file), hook toast/mobile |
| Dipendenze morte | Vedi §7 (dozzine di Radix/recharts/cmdk/… solo per UI non importata) |
| Naming | `package.json` name `"my-project"`; metadata “Hardware Store Counter” |
| Tipizzazione debole | `as any` su update Firestore (`store.ts:298`, `305`, `755`, `1144-1145`) |
| Duplicazione | Contatori categorie in `page.tsx:71,142` vs filtri in `getFilteredSlips`; CSS doppio |
| Consistenza | Commento “demo” vs produzione; emoji ovunque vs lucide |

---

## 5. Performance, UX, accessibilità

### Performance

- Listener su **tutta** la collection `slips` ordinata (`store.ts:452`) — ok per pochi dati, fragile con crescita.
- Pagina interamente `"use client"` — niente RSC/data server.
- Bundle gonfiato da dipendenze UI inutilizzate (finché il tree-shaking non le esclude tutte).
- `images.unoptimized: true` — niente ottimizzazione immagini Next.

### UX

- Flusso operatori/scadenze/conflitti sync curato; banner errori sync (`page.tsx:153-155`).
- Header denso su mobile (scroll orizzontale).
- FAB + bottone contestuale creazione (`quick-actions.tsx`) chiaro.
- Contatti assenti da “Tutti” può confondere.

### Accessibilità

- Buone `aria-label` / `sr-only` su header e filtri.
- `lang="en"` errato.
- Molte emoji come unico segnale visivo (categorie, urgenza).
- Calendario/long-press stampa: attenzione a focus e alternative tastiera (c’è percorso tastiera su messaggio in `slip-print-button.tsx:52-55`).

---

## 6. Build / test / lint (eseguiti in questa revisione)

| Comando | Esito |
|---------|--------|
| `npm ci` | OK (305 pacchetti) |
| `npm run typecheck` | **PASS** |
| `npm test` | **PASS** — 62/62 |
| `npm run build` | **PASS** — Next 16.2.6, route statica `/` |
| `npm run lint` | **FAIL** — `eslint: not found` |
| `npm audit` | **12** vulnerabilità |

---

## 7. Dipendenze: obsolete e inutilizzate

### Usate dal grafo raggiungibile da `app/`

`next`, `react`, `react-dom`, `firebase`, `zustand`, `pdfmake`, `lucide-react`, `date-fns`, `clsx`, `tailwind-merge`, `class-variance-authority`, `react-day-picker`, `@vercel/analytics`, e pochi Radix (`dialog`, `alert-dialog`, `dropdown-menu`, `popover`, `slot`, `visually-hidden`).

### Probabilmente inutilizzate (solo kit shadcn / dead imports)

Esempi: `@hookform/resolvers`, `zod`, `react-hook-form`, `recharts`, `cmdk`, `vaul`, `embla-carousel-react`, `input-otp`, `sonner`, `next-themes`, `react-resizable-panels`, quasi tutti gli altri `@radix-ui/*`, più i file UI non raggiunti.

### Aggiornamenti rilevanti

- **next** 16.2.6 → **16.5.2+** (security)
- **firebase** 12.13 → 12.19 (wanted) / 13.x latest
- Allineare un solo package manager (npm **o** pnpm)

---

## 8. Azioni prioritarie

### Critiche (subito)

1. **Chiudere Firestore**: regole deny-by-default; accesso solo utenti autenticati (o meccanismo equivalente forte). Versionare `firestore.rules` nel repo.
2. **Verificare esposizione dati** già avvenuta; pianificare rotazione/comunicazione se servono.
3. **Allineare delete**: o permettere delete autenticato per lo svuota-cestino, o cambiare `emptyTrash` per non dipendere da `delete` non autorizzato.
4. **Aggiornare Next** a patch security (≥ 16.5.2) e rieseguire `audit` / build / test.
5. Rimuovere dal Cestino il probe `cursorSecurityReviewProbe1797458313` / `[REMOVED_PROBE]`.

### Importanti

6. Introdurre **Firebase Auth** (o Cloudflare Access / equivalente) e far sì che il gate operatori non sia l’unica barriera.
7. App Check + restrizioni API key Firebase.
8. Sistemare script `lint` (aggiungere `eslint` + config flat) o togliere lo script.
9. Un solo lockfile; rinominare package `my-project` → `fernot`.
10. Applicare font / `lang="it"` / metadata corretti (`layout.tsx`).
11. Correggere commento `slipLinks`; rimuovere `firebase-config.js` duplicato, zip spurio, `styles/globals.css` morto.
12. Decidere se `isReadOnly` e PIN vanno implementati o eliminati.

### Nice-to-have

13. Spezzare `store.ts` / `slip-editor.tsx`; eliminare UI shadcn non usata e dipendenze relative.
14. Paginazione o query Firestore per scaffale/data.
15. Await su `restoreSlip` in agenda.
16. README operativo (setup Firebase, regole, deploy Vercel, profili operatori).
17. CI: `typecheck` + `test` + `build` (+ audit) su PR.

---

## Sintesi

Fernot è un’app Next/Firebase matura sul piano UX e sync offline, con test solidi e build verde. Il rischio dominante **non** è il codice React: è l’**assenza di autenticazione reale** combinata con **regole Firestore che espongono e permettono di scrivere i dati di produzione**. Finché non si chiudono le regole e non si introduce Auth (o un controllo di accesso equivalente), ogni altro miglioramento è secondario.
