"use client"

import { useEffect, useRef, useState } from "react"
import { FolderOpen, Plus } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"

export function AllCategoryButton({ selected, count, onSelect, onCreate }: {
  selected: boolean; count: number; onSelect: () => void; onCreate: (name: string) => string | null
}) {
  const [menu, setMenu] = useState(false)
  const [form, setForm] = useState(false)
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const press = useRef<{ timeout: number; x: number; y: number } | null>(null)
  const wasLong = useRef(false)
  const cancel = () => { if (press.current) window.clearTimeout(press.current.timeout); press.current = null }
  useEffect(() => cancel, [])
  return <>
    <Popover open={menu} onOpenChange={setMenu}>
      <PopoverAnchor asChild>
        <Button type="button" size="sm" variant={selected ? "default" : "outline"} aria-expanded={menu}
          title="Tutti. Tieni premuto o premi freccia giù per creare una categoria."
          aria-keyshortcuts="ArrowDown"
          className="category-nav-button h-9 shrink-0 select-none gap-1.5 rounded-xl px-2.5 [-webkit-touch-callout:none] sm:gap-2 sm:px-3"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return
            cancel(); wasLong.current = false
            const {clientX: x, clientY: y} = event
            press.current = {x,y,timeout:window.setTimeout(() => { press.current=null; wasLong.current=true; setMenu(true) }, 500)}
          }}
          onPointerMove={(event) => { if (press.current && Math.hypot(event.clientX-press.current.x,event.clientY-press.current.y)>9) cancel() }}
          onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
          onContextMenu={(event) => { event.preventDefault(); cancel(); wasLong.current=true; setMenu(true) }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || (event.shiftKey && event.key === "F10") || event.key === "ContextMenu") {
              event.preventDefault(); setMenu(true)
            }
          }}
          onClick={(event) => {
            if (wasLong.current && event.detail > 0) { wasLong.current=false; return }
            setMenu(false); onSelect()
          }}>
          <FolderOpen className="h-4 w-4" aria-hidden="true"/><span>Tutti</span>
          <span className="rounded-full border border-border bg-secondary px-1.5 text-[10px] font-semibold text-secondary-foreground">{count}</span>
        </Button>
      </PopoverAnchor>
      <PopoverContent align="start" sideOffset={6} onOpenAutoFocus={(event) => { if (wasLong.current) event.preventDefault() }} className="w-auto min-w-48 rounded-xl p-1">
        <Button type="button" variant="ghost" className="min-h-11 w-full justify-start gap-2" onClick={() => { setMenu(false); setName(""); setError(""); setForm(true) }}>
          <Plus aria-hidden="true" className="h-4 w-4"/>Crea nuova categoria
        </Button>
      </PopoverContent>
    </Popover>
    <Dialog open={form} onOpenChange={setForm}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl sm:max-w-sm">
        <DialogHeader><DialogTitle>Nuova categoria</DialogTitle><DialogDescription>Le categorie personalizzate restano su questo browser.</DialogDescription></DialogHeader>
        <form className="space-y-3" onSubmit={(event) => {
          event.preventDefault()
          if (!name.trim()) return
          if (!onCreate(name)) { setError("Nome già usato oppure memoria del browser non disponibile."); return }
          setForm(false)
        }}>
          <Input autoFocus value={name} onChange={(event) => {setName(event.target.value);setError("")}} aria-label="Nome categoria" placeholder="Nome categoria" maxLength={40}/>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter><Button type="submit" disabled={!name.trim()}>Crea categoria</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>
}
