"use client"

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import { Button } from "@/components/ui/button"
import { Plus, Trash2 } from "lucide-react"
import { newQuoteLine, quoteHeaders, quoteMaxRows, quoteTotalCents, quoteTotalInput, type QuoteLine } from "@/lib/slip-quote"

export function QuoteLines({ lines, readOnly, onChange, onBlur }: { lines: QuoteLine[]; readOnly: boolean; onChange: (lines: QuoteLine[]) => void; onBlur: () => void }) {
  const [editingTotal, setEditingTotal] = useState<string | null>(null)
  const newArticleId = useRef<string | null>(null)
  const articleInputs = useRef(new Map<string, HTMLTextAreaElement>())
  useLayoutEffect(() => {
    const input = newArticleId.current ? articleInputs.current.get(newArticleId.current) : undefined
    if (input) {
      newArticleId.current = null
      input.focus()
    }
  }, [lines])
  const appendArticle = () => {
    if (readOnly || lines.length >= quoteMaxRows) return
    const id = crypto.randomUUID()
    newArticleId.current = id
    onChange([...lines, newQuoteLine(id)])
  }
  const onEnter = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, next: "quantity" | "unitPrice" | "article") => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey || readOnly) return
    event.preventDefault()
    event.stopPropagation()
    if (event.repeat) return
    if (next === "article") appendArticle()
    else event.currentTarget.closest("[data-quote-row]")?.querySelector<HTMLInputElement>(`[data-quote-field="${next}"]`)?.focus()
  }
  const inputStyle = "min-h-10 w-full min-w-0 rounded-lg border border-input bg-background px-1.5 py-1 text-[16px] sm:px-2 sm:text-sm"
  const grid = "grid grid-cols-[minmax(0,2.85fr)_minmax(2.15rem,.61fr)_minmax(3.35rem,.8fr)_minmax(3.35rem,.8fr)_24px] gap-1 sm:gap-2"
  const articleSizing = "min-h-10 whitespace-pre-wrap [overflow-wrap:anywhere] px-1.5 py-1 text-[16px] sm:px-2 sm:text-sm"
  const editable = (index: number, field: keyof Omit<QuoteLine, "id">, value: string) => onChange(lines.map((line, i) => i === index ? { ...line, [field]: value } : line))
  return <section aria-label="Righe del preventivo" className="mt-4 min-w-0 rounded-xl border border-border bg-background/70 p-2 sm:p-3">
    <div className={grid + " items-end px-0.5 pb-2 text-[10px] font-semibold leading-tight text-muted-foreground sm:text-xs"}>
      {quoteHeaders.map((label) => <span key={label}>{label}</span>)}
    </div>
    {!lines.length && <p className="px-1 pb-2 text-xs text-muted-foreground">Nessun articolo inserito.</p>}
    <div className="grid gap-1.5">
      {lines.map((line, index) => {
        const invalid = Boolean(line.totalOverride.trim() && quoteTotalCents(line) === null)
        return <div key={line.id} data-quote-row className={grid + " items-start"}>
          <div className="relative min-w-0">
            <div aria-hidden="true" className={articleSizing + " invisible border border-transparent"}>{line.article + " "}</div>
            <textarea ref={(node) => { if (node) articleInputs.current.set(line.id, node); else articleInputs.current.delete(line.id) }} rows={1}
              aria-label={`Articolo ${index + 1}`} className={articleSizing + " absolute inset-0 h-full w-full resize-none overflow-hidden rounded-lg border border-input bg-background"}
              value={line.article} maxLength={500} disabled={readOnly} enterKeyHint="next"
              onChange={(e) => editable(index, "article", e.target.value)} onKeyDown={(e) => onEnter(e, "quantity")} onBlur={onBlur} />
          </div>
          <input data-quote-field="quantity" enterKeyHint="next" onKeyDown={(e) => onEnter(e, "unitPrice")} aria-label={`Quantità ${index + 1}`} className={inputStyle} inputMode="decimal" value={line.quantity} maxLength={16} disabled={readOnly} onChange={(e) => editable(index, "quantity", e.target.value)} onBlur={onBlur} />
          <input data-quote-field="unitPrice" enterKeyHint="next" onKeyDown={(e) => onEnter(e, "article")} aria-label={`Prezzo unitario ${index + 1}`} className={inputStyle} inputMode="decimal" value={line.unitPrice} maxLength={16} disabled={readOnly} onChange={(e) => editable(index, "unitPrice", e.target.value)} onBlur={onBlur} />
          <input aria-label={`Totale ${index + 1}`} className={inputStyle} inputMode="decimal" value={editingTotal === line.id ? line.totalOverride : line.totalOverride || quoteTotalInput(line)} placeholder={editingTotal === line.id ? quoteTotalInput(line) : undefined} onFocus={() => setEditingTotal(line.id)} title="Modifica il totale o svuotalo per tornare al calcolo automatico" aria-invalid={invalid} maxLength={16} disabled={readOnly} onChange={(e) => editable(index, "totalOverride", e.target.value)} onBlur={() => { setEditingTotal(null); onBlur() }} />
          <button type="button" aria-label={`Rimuovi articolo ${index + 1}`} className="grid min-h-10 place-items-center rounded text-muted-foreground hover:text-destructive disabled:invisible" disabled={readOnly} onClick={() => onChange(lines.filter((_, i) => i !== index))}><Trash2 size={14} /></button>
        </div>
      })}
    </div>
    {!readOnly && <Button type="button" size="sm" variant="outline" className="mt-2 min-h-10 gap-1" disabled={lines.length >= quoteMaxRows} onClick={appendArticle}><Plus size={14} aria-hidden="true" />Aggiungi articolo</Button>}
  </section>
}
