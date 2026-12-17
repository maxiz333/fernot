"use client"

import { FormEvent, useEffect, useState } from "react"
import {
  abandonStaleOwnerEmailLink,
  classifyPastedAuthLink,
  clearEmailLinkQuery,
  clearInviteHash,
  completeOwnerEmailLinkIfPresent,
  hasPendingInviteLink,
  isStaleOwnerEmailLinkError,
  joinWithInvite,
  peekInviteLink,
  sendOwnerSignInLink,
} from "@/lib/shop-access"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

function italianAuthError(code: string | undefined): string {
  switch (code) {
    case "auth/invalid-email":
      return "Indirizzo email non valido."
    case "auth/user-disabled":
      return "Questo account è disabilitato."
    case "auth/invalid-action-code":
    case "auth/expired-action-code":
      return "Il link non è più valido. Richiedine uno nuovo."
    case "auth/invalid-credential":
      return "Email non corrispondente al link. Controlla e riprova."
    case "auth/too-many-requests":
      return "Troppi tentativi. Attendi qualche minuto e riprova."
    case "auth/network-request-failed":
      return "Connessione non disponibile. Controlla la rete e riprova."
    case "auth/operation-not-allowed":
      return "L’accesso via email non è ancora attivo su Firebase."
    case "auth/unauthorized-continue-uri":
      return "Questo dominio non è autorizzato in Firebase Authentication."
    case "auth/admin-restricted-operation":
      return "Accesso anonimo non ancora attivo su Firebase."
    default:
      return "Operazione non riuscita. Riprova."
  }
}

const STALE_LINK_RECOVERY =
  "Il link precedente non è più valido. Inserisci l’email per riceverne uno nuovo."

type GateMode = "waiting" | "ask" | "owner" | "sent" | "confirm-email" | "joining"

/**
 * Staff land here without a session: they need an invite link from the owner.
 * Owner uses passwordless email link. Invite links are processed automatically.
 * On iOS Home Screen (isolated storage), users can paste the link instead of opening it in Safari.
 */
export function AuthGate({ onReady }: { onReady?: () => void }) {
  const [mode, setMode] = useState<GateMode>("waiting")
  const [email, setEmail] = useState("")
  const [pastedLink, setPastedLink] = useState("")
  const [pendingEmailLink, setPendingEmailLink] = useState<string | null>(null)
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState("Preparazione…")

  const goRequestFreshOwnerLink = (message = STALE_LINK_RECOVERY) => {
    abandonStaleOwnerEmailLink()
    setPendingEmailLink(null)
    setPastedLink("")
    setError(message)
    setMode("owner")
  }

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const emailLinkResult = await completeOwnerEmailLinkIfPresent()
        if (cancelled) return
        if (emailLinkResult === "signed-in") {
          onReady?.()
          return
        }
        if (emailLinkResult === "need-email") {
          setPendingEmailLink(null)
          setError("")
          setMode("confirm-email")
          setStatus("")
          return
        }
        if (emailLinkResult === "invalid-link") {
          // Stale/used oobCode was still in the address bar (or paired with emailForSignIn).
          goRequestFreshOwnerLink()
          return
        }
      } catch (cause) {
        const code = cause && typeof cause === "object" && "code" in cause
          ? String((cause as { code?: string }).code)
          : undefined
        if (!cancelled) {
          if (isStaleOwnerEmailLinkError(cause)) {
            goRequestFreshOwnerLink()
          } else {
            setError(italianAuthError(code))
            setMode("owner")
          }
        }
        return
      }

      const invite = peekInviteLink()
      if (!invite) {
        if (!cancelled) setMode("ask")
        return
      }
      if (!cancelled) {
        setMode("joining")
        setStatus("Collegamento di questo dispositivo…")
        setBusy(true)
        setError("")
      }
      try {
        await joinWithInvite(invite)
        onReady?.()
      } catch (cause) {
        clearInviteHash()
        const code = cause && typeof cause === "object" && "code" in cause
          ? String((cause as { code?: string }).code)
          : undefined
        if (!cancelled) {
          setError(cause instanceof Error && !code ? cause.message : italianAuthError(code))
          setMode("ask")
        }
      } finally {
        if (!cancelled) setBusy(false)
      }
    }
    void run()
    return () => { cancelled = true }
    // goRequestFreshOwnerLink is stable enough for mount-only bootstrap; omit from deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onReady])

  useEffect(() => {
    const onHash = () => {
      if (hasPendingInviteLink()) window.location.reload()
    }
    window.addEventListener("hashchange", onHash)
    return () => window.removeEventListener("hashchange", onHash)
  }, [])

  const submitOwnerEmail = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError("")
    setBusy(true)
    try {
      // Scrub a leftover oobCode from the address bar so a refresh cannot reuse it.
      // Do not clear emailForSignIn here — sendOwnerSignInLink writes the new value.
      clearEmailLinkQuery()
      await sendOwnerSignInLink(email)
      setPendingEmailLink(null)
      setMode("sent")
    } catch (cause) {
      const code = cause && typeof cause === "object" && "code" in cause
        ? String((cause as { code?: string }).code)
        : undefined
      setError(italianAuthError(code))
    } finally {
      setBusy(false)
    }
  }

  const submitConfirmEmail = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError("")
    setBusy(true)
    try {
      const result = await completeOwnerEmailLinkIfPresent(
        email,
        pendingEmailLink ?? undefined,
      )
      if (result === "signed-in") {
        setPendingEmailLink(null)
        onReady?.()
        return
      }
      if (result === "need-email") {
        setError("Inserisci l’email a cui abbiamo mandato il link.")
        return
      }
      if (result === "invalid-link") {
        goRequestFreshOwnerLink()
        return
      }
      goRequestFreshOwnerLink("Link non valido. Richiedine uno nuovo.")
    } catch (cause) {
      const code = cause && typeof cause === "object" && "code" in cause
        ? String((cause as { code?: string }).code)
        : undefined
      if (isStaleOwnerEmailLinkError(cause)) {
        goRequestFreshOwnerLink()
      } else {
        setError(italianAuthError(code))
      }
    } finally {
      setBusy(false)
    }
  }

  const submitPastedLink = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError("")

    const classified = classifyPastedAuthLink(pastedLink)
    if (classified.kind === "unrecognized") {
      setError(
        pastedLink.trim()
          ? "Link non riconosciuto. Incolla il link ricevuto via email o dal titolare."
          : "Incolla un link di accesso.",
      )
      return
    }
    if (classified.kind === "malformed-invite") {
      setError("Questo link di accesso non è valido. Chiedi un nuovo link al titolare.")
      return
    }

    setBusy(true)
    try {
      if (classified.kind === "invite") {
        setMode("joining")
        setStatus("Collegamento di questo dispositivo…")
        await joinWithInvite(classified.payload)
        setPastedLink("")
        onReady?.()
        return
      }

      const result = await completeOwnerEmailLinkIfPresent(undefined, classified.url)
      if (result === "signed-in") {
        setPastedLink("")
        setPendingEmailLink(null)
        onReady?.()
        return
      }
      if (result === "need-email") {
        // Keep the pasted Firebase link so the user only needs to confirm email.
        setPendingEmailLink(classified.url)
        setPastedLink("")
        setError("")
        setMode("confirm-email")
        return
      }
      if (result === "invalid-link") {
        goRequestFreshOwnerLink()
        return
      }
      setError("Link non valido. Richiedine uno nuovo.")
    } catch (cause) {
      const code = cause && typeof cause === "object" && "code" in cause
        ? String((cause as { code?: string }).code)
        : undefined
      if (classified.kind === "email-link" && isStaleOwnerEmailLinkError(cause)) {
        goRequestFreshOwnerLink()
      } else {
        setError(cause instanceof Error && !code ? cause.message : italianAuthError(code))
        if (classified.kind === "invite") setMode("ask")
      }
    } finally {
      setBusy(false)
    }
  }

  if (mode === "waiting" || mode === "joining") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-live="polite">
          <div className="mb-3 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <h1 className="text-xl font-bold">Fernot</h1>
          </div>
          <p className="text-sm text-muted-foreground" role="status">{status}</p>
          {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
        </section>
      </main>
    )
  }

  if (mode === "sent") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="sent-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <div>
              <h1 id="sent-title" className="text-xl font-bold">Fernot</h1>
              <p className="text-sm text-muted-foreground">Link inviato</p>
            </div>
          </div>
          <p className="text-sm leading-6 text-muted-foreground" role="status">
            Ti abbiamo mandato un link. Aprilo su questo dispositivo per entrare. Se lo apri su un altro dispositivo, ti chiederemo di riscrivere l’email.
          </p>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Se usi l’icona sulla Home, copia il link dall’email e incollalo qui sotto (non serve riaprire Safari).
          </p>
          <form onSubmit={(event) => { void submitPastedLink(event) }} className="mt-4 space-y-3">
            <label className="grid gap-1.5 text-sm font-medium">
              Incolla il link ricevuto
              <Input
                type="url"
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://…"
                value={pastedLink}
                onChange={(event) => setPastedLink(event.target.value)}
                className="h-11 rounded-xl"
              />
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !pastedLink.trim()} className="h-11 w-full rounded-xl">
              {busy ? "Accesso…" : "Entra con il link"}
            </Button>
          </form>
          <Button type="button" variant="ghost" className="mt-4 w-full text-xs text-muted-foreground" onClick={() => { setMode("owner"); setError(""); setPastedLink("") }}>
            Usa un’altra email / richiedi un nuovo link
          </Button>
        </section>
      </main>
    )
  }

  if (mode === "confirm-email") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="confirm-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <div>
              <h1 id="confirm-title" className="text-xl font-bold">Fernot</h1>
              <p className="text-sm text-muted-foreground">Completa il link già ricevuto</p>
            </div>
          </div>
          <form onSubmit={(event) => { void submitConfirmEmail(event) }} className="space-y-4">
            <p className="text-sm leading-6 text-muted-foreground">
              {pendingEmailLink
                ? "Hai incollato un link di accesso. Conferma l’email a cui lo abbiamo mandato per entrare su questo dispositivo."
                : "C’è un link di accesso in questo indirizzo. Conferma l’email a cui lo abbiamo mandato per completare l’accesso."}
            </p>
            <label className="grid gap-1.5 text-sm font-medium">
              Email del link
              <Input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11 rounded-xl" />
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !email.trim()} className="h-11 w-full rounded-xl">
              {busy ? "Accesso…" : "Completa accesso con il link"}
            </Button>
          </form>
          <div className="mt-3 space-y-1">
            <Button
              type="button"
              variant="ghost"
              className="w-full text-xs text-muted-foreground"
              onClick={() => goRequestFreshOwnerLink()}
            >
              Il link non funziona: richiedi un nuovo link
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="w-full text-xs text-muted-foreground"
              onClick={() => {
                abandonStaleOwnerEmailLink()
                setPendingEmailLink(null)
                setError("")
                setMode("ask")
              }}
            >
              Torna indietro
            </Button>
          </div>
        </section>
      </main>
    )
  }

  if (mode === "owner") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="owner-title">
          <div className="mb-5 flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
            <div>
              <h1 id="owner-title" className="text-xl font-bold">Fernot</h1>
              <p className="text-sm text-muted-foreground">Titolare: ricevi un nuovo link</p>
            </div>
          </div>
          <form onSubmit={(event) => { void submitOwnerEmail(event) }} className="space-y-4">
            <p className="text-sm leading-6 text-muted-foreground">
              Solo il titolare: inserisci l’email e ti mandiamo un link di accesso nuovo (senza password). Se hai già un link valido, torna indietro e incollalo.
            </p>
            <label className="grid gap-1.5 text-sm font-medium">
              Email
              <Input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} className="h-11 rounded-xl" />
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !email.trim()} className="h-11 w-full rounded-xl">
              {busy ? "Invio…" : "Mandami un nuovo link"}
            </Button>
            <Button type="button" variant="ghost" className="w-full text-xs text-muted-foreground" onClick={() => { setMode("ask"); setError(""); setPastedLink("") }}>
              Torna indietro / incolla un link esistente
            </Button>
          </form>
        </section>
      </main>
    )
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="access-title">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
          <div>
            <h1 id="access-title" className="text-xl font-bold">Fernot</h1>
            <p className="text-sm text-muted-foreground">Accesso dispositivo</p>
          </div>
        </div>
        <div className="space-y-4">
          <p className="text-sm leading-6 text-muted-foreground">
            Hai già un link? Aprilo su questo dispositivo, oppure (Home Screen iOS) copialo e incollalo qui sotto. Poi scegli il tuo nome come sempre.
          </p>
          <form onSubmit={(event) => { void submitPastedLink(event) }} className="space-y-3">
            <label className="grid gap-1.5 text-sm font-medium">
              Incolla un link esistente
              <Input
                type="url"
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://…"
                value={pastedLink}
                onChange={(event) => setPastedLink(event.target.value)}
                className="h-11 rounded-xl"
              />
            </label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={busy || !pastedLink.trim()} className="h-11 w-full rounded-xl">
              {busy ? "Accesso…" : "Entra con il link"}
            </Button>
          </form>
          <Button type="button" variant="link" className="h-auto px-0 text-xs text-muted-foreground" onClick={() => { setMode("owner"); setError(""); setPastedLink("") }}>
            Titolare: non ho un link — mandamene uno via email
          </Button>
        </div>
      </section>
    </main>
  )
}
