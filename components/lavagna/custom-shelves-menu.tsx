"use client"

import { useState } from "react"
import { ChevronDown, FolderOpen, Plus, Sparkles } from "lucide-react"
import { useStore, isWorkflowClosed } from "@/lib/store"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

const standardShelves = new Set(["preventivi", "ordini", "clienti", "note"])
const emojis = ["📁", "🔧", "⚙️", "🏠", "💡", "📐", "🔩", "🪵"]

export function CustomShelvesMenu({ activeShelfId, onSelect }: { activeShelfId: string | null; onSelect: (id: string) => void }) {
  const { shelves, slips, slipStatuses, orderProgress, addShelf } = useStore()
  const customShelves = shelves.filter((shelf) => !standardShelves.has(shelf.id))
  const [dialogOpen, setDialogOpen] = useState(false)
  const [name, setName] = useState("")
  const [emoji, setEmoji] = useState("📁")
  const createShelf = () => {
    if (!name.trim()) return
    addShelf(name.trim(), emoji)
    setName("")
    setEmoji("📁")
    setDialogOpen(false)
  }
  return <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button type="button" variant="outline" size="sm" className="h-9 shrink-0 gap-1.5 rounded-xl px-2.5" aria-label="Scaffali personalizzati"><FolderOpen className="h-4 w-4"/><span>Scaffali</span><ChevronDown className="h-3.5 w-3.5"/></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="start" sideOffset={6} className="max-h-[60dvh] w-[min(19rem,calc(100vw-1.5rem))] overflow-y-auto rounded-xl">
        <DropdownMenuLabel>Scaffali personali</DropdownMenuLabel>
        {customShelves.length ? customShelves.map((shelf) => {
          const count = slips.filter((slip) => slip.shelfId === shelf.id && !isWorkflowClosed(slip, slipStatuses, orderProgress)).length
          return <DropdownMenuItem key={shelf.id} onSelect={() => onSelect(shelf.id)} className="min-h-11 gap-2">
            <span aria-hidden="true">{shelf.icon || "📁"}</span><span className="min-w-0 flex-1 truncate">{shelf.name}</span><span className="rounded-full border px-1.5 text-[10px] font-semibold">{count}</span>{activeShelfId === shelf.id && <span className="sr-only">Selezionato</span>}
          </DropdownMenuItem>
        }) : <div className="px-2 py-2 text-xs text-muted-foreground">Nessuno scaffale personale</div>}
        <DropdownMenuSeparator/>
        <DropdownMenuItem onSelect={() => setDialogOpen(true)} className="min-h-11 gap-2"><Plus className="h-4 w-4"/>Crea scaffale</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
      <DialogContent className="max-w-[calc(100%-2rem)] rounded-2xl sm:max-w-sm">
        <DialogHeader><DialogTitle>Nuovo scaffale</DialogTitle></DialogHeader>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Scegli un’icona">{emojis.map((value) => <button key={value} type="button" aria-label={`Icona ${value}`} aria-pressed={emoji === value} onClick={() => setEmoji(value)} className={`h-10 w-10 rounded-lg text-xl ${emoji === value ? "bg-primary/15 ring-2 ring-primary" : "bg-muted"}`}>{value}</button>)}</div>
        <div className="flex gap-2"><Input autoFocus aria-label="Nome scaffale" value={name} onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") createShelf() }} placeholder="Nome scaffale" className="min-w-0"/><Button type="button" onClick={createShelf} disabled={!name.trim()} className="gap-1"><Sparkles className="h-4 w-4"/>Crea</Button></div>
      </DialogContent>
    </Dialog>
  </>
}
