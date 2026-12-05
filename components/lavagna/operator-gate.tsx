"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { clearLocalOperatorSession, getLocalOperatorId, readLocalOperators, saveLocalOperators, unlockLocalOperator, type LocalOperator } from "@/lib/operator-local"

export function OperatorGate({ onReady }: { onReady: () => void }) {
  const [operators, setOperators] = useState<LocalOperator[]>([])
  const [setup, setSetup] = useState<Array<{ name: string; pin: string }>>([
    { name: "", pin: "" }, { name: "", pin: "" }, { name: "", pin: "" }, { name: "", pin: "" },
  ])
  const [selected, setSelected] = useState("")
  const [pin, setPin] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const list = readLocalOperators()
    setOperators(list)
    const active = getLocalOperatorId()
    if (active) onReady()
    else if (list[0]) setSelected(list[0].id)
  }, [onReady])

  const configure = async () => {
    setError(""); setBusy(true)
    try {
      await saveLocalOperators(setup)
      const list = readLocalOperators()
      setOperators(list); setSelected(list[0]?.id ?? "")
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Configurazione non riuscita.") }
    finally { setBusy(false) }
  }

  const unlock = async () => {
    setError(""); setBusy(true)
    try {
      if (await unlockLocalOperator(selected, pin)) { setPin(""); onReady() }
      else setError("PIN non corretto.")
    } finally { setBusy(false) }
  }

  const reset = () => {
    clearLocalOperatorSession()
    try { localStorage.removeItem("fernot-local-operators-v1") } catch { /* local storage unavailable */ }
    setOperators([]); setError("")
  }

  return <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
    <section className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-xl sm:p-7" aria-labelledby="operator-title">
      <div className="mb-5 flex items-center gap-3"><span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-xl">🔧</span><div><h1 id="operator-title" className="text-xl font-bold">Fernot</h1><p className="text-sm text-muted-foreground">Selezione operatore sul dispositivo</p></div></div>
      {operators.length === 4 ? <form onSubmit={event => { event.preventDefault(); void unlock() }} className="space-y-4">
        <label className="grid gap-1.5 text-sm font-medium">Operatore<select value={selected} onChange={event => setSelected(event.target.value)} className="h-11 rounded-xl border border-input bg-background px-3 text-foreground">{operators.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label className="grid gap-1.5 text-sm font-medium">PIN a quattro cifre<Input autoComplete="off" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} type="password" value={pin} onChange={event => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))} className="h-11 rounded-xl text-center text-lg tracking-[0.5em]" aria-label="PIN a quattro cifre" /></label>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="submit" disabled={busy || pin.length !== 4} className="h-11 w-full rounded-xl">Entra</Button>
        <Button type="button" variant="ghost" onClick={reset} className="w-full text-xs text-muted-foreground">Riconfigura questo dispositivo</Button>
      </form> : <div className="space-y-4">
        <p className="text-sm leading-6 text-muted-foreground">Configura quattro operatori su questo dispositivo. Nomi e PIN restano nel browser; nei fogli viene salvato solo un identificatore neutro. Per riconoscere le attribuzioni anche su altri dispositivi, configura le persone nello stesso ordine.</p>
        <div className="space-y-3">{setup.map((item, index) => <div key={index} className="grid grid-cols-[minmax(0,1fr)_7rem] gap-2"><label className="sr-only" htmlFor={`op-name-${index}`}>Nome operatore {index + 1}</label><Input id={`op-name-${index}`} value={item.name} onChange={event => setSetup(previous => previous.map((value, i) => i === index ? { ...value, name: event.target.value } : value))} placeholder={`Operatore ${index + 1}`} className="h-11 rounded-xl" /><label className="sr-only" htmlFor={`op-pin-${index}`}>PIN operatore {index + 1}</label><Input id={`op-pin-${index}`} type="password" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={item.pin} onChange={event => setSetup(previous => previous.map((value, i) => i === index ? { ...value, pin: event.target.value.replace(/\D/g, "").slice(0, 4) } : value))} placeholder="PIN 4 cifre" className="h-11 rounded-xl text-center" /></div>)}</div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <Button type="button" disabled={busy || setup.some(item => !item.name.trim() || item.pin.length !== 4)} onClick={() => void configure()} className="h-11 w-full rounded-xl">Salva operatori su questo dispositivo</Button>
      </div>}
      <p className="mt-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:text-amber-200">Il PIN è solo una comodità locale, non autentica l’utente e non protegge l’app o il database. I permessi Firebase attuali restano invariati.</p>
    </section>
  </main>
}
