"use client"

import { FormEvent, useState } from "react"
import { signInWithEmailAndPassword } from "firebase/auth"
import { auth } from "@/lib/firebase"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

function italianAuthError(code: string | undefined): string {
  switch (code) {
    case "auth/invalid-email":
      return "Indirizzo email non valido."
    case "auth/user-disabled":
      return "Questo account è disabilitato. Contatta chi gestisce Fernot."
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Email o password non corretti."
    case "auth/too-many-requests":
      return "Troppi tentativi. Attendi qualche minuto e riprova."
    case "auth/network-request-failed":
      return "Connessione non disponibile. Controlla la rete e riprova."
    case "auth/operation-not-allowed":
      return "Accesso email/password non ancora attivo su Firebase."
    default:
      return "Configurazione non riuscita. Riprova."
  }
}

/** One-time shop account setup for this browser/device. Day-to-day staff only see OperatorGate. */
export function AuthGate({ onSignedIn }: { onSignedIn: () => void }) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setError("")
    setBusy(true)
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password)
      onSignedIn()
    } catch (cause) {
      const code = cause && typeof cause === "object" && "code" in cause
        ? String((cause as { code?: string }).code)
        : undefined
      setError(italianAuthError(code))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
      <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="auth-title">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl" aria-hidden="true">🔧</span>
          <div>
            <h1 id="auth-title" className="text-xl font-bold">Fernot</h1>
            <p className="text-sm text-muted-foreground">Prima configurazione di questo dispositivo</p>
          </div>
        </div>
        <form onSubmit={(event) => { void submit(event) }} className="space-y-4">
          <p className="text-sm leading-6 text-muted-foreground">
            Inserisci una sola volta l’account condiviso del negozio. Resta collegato su questo browser:
            al riavvio e nei giorni successivi si sceglie solo il nome operatore, come sempre.
          </p>
          <label className="grid gap-1.5 text-sm font-medium">
            Email del negozio
            <Input
              type="email"
              autoComplete="username"
              inputMode="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="h-11 rounded-xl"
              aria-label="Email del negozio"
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Password del negozio
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="h-11 rounded-xl"
              aria-label="Password del negozio"
            />
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy || !email.trim() || !password} className="h-11 w-full rounded-xl">
            {busy ? "Configurazione…" : "Configura questo dispositivo"}
          </Button>
          <p className="text-xs leading-5 text-muted-foreground">
            Non serve ripetere questo passaggio ogni giorno. Usalo solo su un dispositivo nuovo o dopo una cancellazione dei dati del browser.
          </p>
        </form>
      </section>
    </main>
  )
}
