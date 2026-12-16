"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Plus, Trash2 } from "lucide-react"
import { newQuoteLine, quoteHeaders, quoteMaxRows, quoteTotalCents, quoteTotalInput, type QuoteLine } from "@/lib/slip-quote"

export function QuoteLines({ lines, readOnly, onChange, onBlur }: { lines: QuoteLine[]; readOnly: boolean; onChange: (lines: QuoteLine[]) => void; onBlur: () => void }) {
  const [editingTotal, setEditingTotal] = useState<string | null>(null)
  const inputStyle = "min-h-10 w-full min-w-0 rounded-lg border border-input bg-background px-1.5 py-1 text-[16px] sm:px-2 sm:text-sm"
  const grid = "grid grid-cols-[minmax(0,2fr)_minmax(0,.8fr)_minmax(0,1.05fr)_minmax(0,1fr)_26px] gap-1 sm:gap-2"
  const editable = (index: number, field: keyof Omit<QuoteLine, "id">, value: string) => onChange(lines.map((line, i) => i === index ? { ...line, [field]: value } : line))
  return <section aria-label="Righe del preventivo" className="mt-4 min-w-0 rounded-xl border border-border bg-background/70 p-2 sm:p-3">
    <div className={grid + " items-end px-0.5 pb-2 text-[10px] font-semibold leading-tight text-muted-foreground sm:text-xs"}>
      {quoteHeaders.map((label) => <span key={label}>{label}</span>)}
    </div>
    {!lines.length && <p className="px-1 pb-2 text-xs text-muted-foreground">Nessun articolo inserito.</p>}
    <div className="grid gap-1.5">
      {lines.map((line, index) => {
        const invalid = Boolean(line.totalOverride.trim() && quoteTotalCents(line) === null)
        return <div key={line.id} className={grid}>
          <input aria-label={`Articolo ${index + 1}`} className={inputStyle} value={line.article} maxLength={500} disabled={readOnly} onChange={(e) => editable(index, "article", e.target.value)} onBlur={onBlur} />
          <input aria-label={`Quantità ${index + 1}`} className={inputStyle} inputMode="decimal" value={line.quantity} maxLength={16} disabled={readOnly} onChange={(e) => editable(index, "quantity", e.target.value)} onBlur={onBlur} />
          <input aria-label={`Prezzo unitario ${index + 1}`} className={inputStyle} inputMode="decimal" value={line.unitPrice} maxLength={16} disabled={readOnly} onChange={(e) => editable(index, "unitPrice", e.target.value)} onBlur={onBlur} />
          <input aria-label={`Totale ${index + 1}`} className={inputStyle} inputMode="decimal" value={editingTotal === line.id ? line.totalOverride : line.totalOverride || quoteTotalInput(line)} placeholder={editingTotal === line.id ? quoteTotalInput(line) : undefined} onFocus={() => setEditingTotal(line.id)} title="Modifica il totale o svuotalo per tornare al calcolo automatico" aria-invalid={invalid} maxLength={16} disabled={readOnly} onChange={(e) => editable(index, "totalOverride", e.target.value)} onBlur={() => { setEditingTotal(null); onBlur() }} />
          <button type="button" aria-label={`Rimuovi articolo ${index + 1}`} className="grid min-h-10 place-items-center rounded text-muted-foreground hover:text-destructive disabled:invisible" disabled={readOnly} onClick={() => onChange(lines.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
        </div>
      })}
    </div>
    {!readOnly && <Button type="button" size="sm" variant="outline" className="mt-2 min-h-10 gap-1" disabled={lines.length >= quoteMaxRows} onClick={() => onChange([...lines, newQuoteLine(crypto.randomUUID())])}><Plus size={14} aria-hidden="true" />Aggiungi articolo</Button>}
  </section>
}
