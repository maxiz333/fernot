"use client"

import { isRepairShelf, repairShelfId } from "@/lib/slip-repair"
import { agendaSection } from "@/lib/agenda-today"
import { useCallback, useEffect, useState } from "react"
import { onAuthStateChanged, signOut, type User } from "firebase/auth"
import { CustomCategoryTab } from "@/components/lavagna/custom-category-tab"
import { AllCategoryButton } from "@/components/lavagna/all-category-button"
import { SlipList } from "@/components/lavagna/slip-list"
import { SlipEditor } from "@/components/lavagna/slip-editor"
import { QuickActions } from "@/components/lavagna/quick-actions"
import { AgendaView } from "@/components/lavagna/agenda-view"
import { SearchBar } from "@/components/lavagna/search-bar"
import { useStore, isWorkflowClosed } from "@/lib/store"
import { cn } from "@/lib/utils"
import { ChevronLeft, PanelLeftClose, PanelLeftOpen, FileText, Package, Users, FolderOpen, Sun, Moon, CalendarCheck2, CalendarDays, Trash2, UserRound, Share2, LogOut, Wrench } from "lucide-react"
import { Button } from "@/components/ui/button"
import { OperatorGate } from "@/components/lavagna/operator-gate"
import { AuthGate } from "@/components/lavagna/auth-gate"
import { auth, authReady } from "@/lib/firebase"
import { clearLocalOperatorSession, getLocalOperatorId, getLocalOperatorName, buildSharedOperatorLink, hasPendingSharedOperatorLink } from "@/lib/operator-local"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

export default function LavagnaPage() {
  const { activeSlipId, shelves, activeSidebarShelfId, slips, slipTasks, trash, subscribeToSlips, isLoading, searchQuery, legacyRepairShelfIds, syncReadError, syncError } = useStore()
  const [panelMode, setPanelMode] = useState<"board" | "today" | "calendar" | "trash">("board")
  const [mobileView, setMobileView] = useState<"sidebar" | "list" | "editor">("list")
  const [desktopSlipListVisible, setDesktopSlipListVisible] = useState(true)
  const [theme, setTheme] = useState<"light" | "dark">("light")
  const [authChecked, setAuthChecked] = useState(false)
  const [shopUser, setShopUser] = useState<User | null>(null)
  const [operatorReady, setOperatorReady] = useState(false)
  const [syncAttempt, setSyncAttempt] = useState(0)
  const [operatorName, setOperatorName] = useState("")
  const [focusTitleId, setFocusTitleId] = useState<string | null>(null)
  const [profileLink, setProfileLink] = useState("")
  const [profileLinkOpen, setProfileLinkOpen] = useState(false)
  const [profileLinkMessage, setProfileLinkMessage] = useState("")
  const [signOutBusy, setSignOutBusy] = useState(false)
  const [signOutError, setSignOutError] = useState("")

  const enterWithOperator = useCallback(() => {
    if (hasPendingSharedOperatorLink()) return
    const id = getLocalOperatorId()
    setOperatorName(getLocalOperatorName(id) ?? "Operatore")
    setOperatorReady(Boolean(id))
  }, [])

  useEffect(() => {
    let unsubscribe = () => {}
    let cancelled = false
    void authReady.then(() => {
      if (cancelled) return
      unsubscribe = onAuthStateChanged(auth, (user) => {
        setShopUser(user)
        setAuthChecked(true)
        if (!user) {
          clearLocalOperatorSession()
          setOperatorReady(false)
          setOperatorName("")
          return
        }
        // Restore operator session only when shop account is already persisted on this device.
        if (hasPendingSharedOperatorLink()) {
          setOperatorReady(false)
          return
        }
        const id = getLocalOperatorId()
        setOperatorName(getLocalOperatorName(id) ?? "Operatore")
        setOperatorReady(Boolean(id))
      })
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const handleSharedProfileLink = () => {
      if (hasPendingSharedOperatorLink()) setOperatorReady(false)
    }
    window.addEventListener("hashchange", handleSharedProfileLink)
    return () => window.removeEventListener("hashchange", handleSharedProfileLink)
  }, [])

  const isSearching = searchQuery.trim().length > 0
  const activeShelf = shelves.find((s) => s.id === activeSidebarShelfId)
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  const todayCount = slips.filter((slip) => {
    const section = agendaSection(slip, slipTasks[slip.id], todayKey)
    return section !== null && section !== "done"
  }).length
  const chooseShelf = (shelfId: string | null) => {
    // Switching category returns to that category's list and clears a detail from the previous one.
    useStore.getState().setActiveSlip(null)
    useStore.getState().setActiveSidebarShelf(shelfId)
    setPanelMode("board")
    setMobileView("list")
    setDesktopSlipListVisible(true)
  }
  const shelfIcon = (icon?: string) => icon === "file-text" ? FileText : icon === "package" ? Package : icon === "users" ? Users : icon === "sticky-note" ? FileText : icon === "wrench" ? Wrench : FolderOpen
  const allCount = slips.filter((slip) => (["preventivi", "ordini", "note", repairShelfId].includes(slip.shelfId) || slip.shelfId.startsWith("shelf-")) && !isWorkflowClosed(slip, useStore.getState().slipStatuses, useStore.getState().orderProgress)).length
  useEffect(() => {
    const reload = () => useStore.getState().loadCustomShelves()
    reload()
    window.addEventListener("storage", reload)
    return () => window.removeEventListener("storage", reload)
  }, [])

  const applyTheme = (next: "light" | "dark") => {
    setTheme(next)
    document.documentElement.classList.toggle("dark", next === "dark")
    try { window.localStorage.setItem("fernot-theme", next) } catch { /* storage can be unavailable */ }
  }

  const openSlipInShelf = (id: string, shelfId: string) => {
    setFocusTitleId(null)
    useStore.getState().setActiveSidebarShelf(isRepairShelf(shelfId, legacyRepairShelfIds) ? repairShelfId : shelfId)
    useStore.getState().setActiveSlip(id)
    setPanelMode("board")
    setDesktopSlipListVisible(true)
    setMobileView("editor")
  }

  useEffect(() => {
    if (!shopUser || !operatorReady) return
    const unsubscribe = subscribeToSlips()
    return () => unsubscribe()
  }, [subscribeToSlips, shopUser, operatorReady, syncAttempt])

  useEffect(() => {
    if (!shopUser || !operatorReady) return
    const retryLocalEdits = () => setSyncAttempt((value) => value + 1)
    window.addEventListener("online", retryLocalEdits)
    return () => window.removeEventListener("online", retryLocalEdits)
  }, [shopUser, operatorReady])

  useEffect(() => {
    try { applyTheme(window.localStorage.getItem("fernot-theme") === "dark" ? "dark" : "light") }
    catch { applyTheme("light") }
  }, [])

  const disconnectShopAccount = async () => {
    if (signOutBusy) return
    setSignOutError("")
    setSignOutBusy(true)
    try {
      clearLocalOperatorSession()
      setOperatorReady(false)
      await signOut(auth)
    } catch {
      setSignOutError("Uscita dall’account negozio non riuscita. Riprova.")
    } finally {
      setSignOutBusy(false)
    }
  }

  if (!authChecked) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <p className="text-sm text-muted-foreground" role="status">Caricamento…</p>
      </main>
    )
  }

  if (!shopUser) return <AuthGate onSignedIn={() => { /* onAuthStateChanged updates shopUser */ }} />

  if (!operatorReady) return <OperatorGate onReady={enterWithOperator} />

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-background">
      {/* Compact header: actions stay within reach on narrow screens. */}
      <header className="relative z-20 min-w-0 shrink-0 overflow-hidden border-b border-border bg-card shadow-sm">
        <div className="fernot-header-scroll px-2 py-2 sm:px-4 sm:py-1">
        <div className="flex w-max min-w-full flex-nowrap items-center gap-2 sm:gap-3">
          <div className="flex shrink-0 items-center gap-2 sm:gap-3"><div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm sm:h-10 sm:w-10"><span className="text-lg">🔧</span></div><div className="shrink-0"><h1 className="text-base font-bold text-foreground sm:text-lg">Fernot</h1></div></div>
          <div className="w-56 shrink-0 sm:mx-2 sm:w-auto sm:min-w-[12rem] sm:flex-1 sm:max-w-md"><SearchBar onSearchChange={(query) => { if (query.trim()) { setMobileView("list"); setDesktopSlipListVisible(true) } }} /></div>
          <div className="flex w-max shrink-0 items-center gap-0.5 sm:gap-1">
          <Button variant="ghost" size="icon" onClick={() => { setPanelMode("today"); setMobileView("list") }} className={cn("relative h-9 w-9 sm:h-10 sm:w-10", panelMode === "today" && "bg-primary/15 text-primary")} aria-label={`Oggi, ${todayCount} attività`} title="Oggi"><CalendarCheck2 className="h-4 w-4" /><span className="sr-only">Oggi</span><span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-primary px-1 text-[9px] leading-4 text-primary-foreground">{todayCount}</span></Button>
          <Button variant="ghost" size="icon" onClick={() => { setPanelMode("calendar"); setMobileView("list") }} className={cn("h-9 w-9 sm:h-10 sm:w-10", panelMode === "calendar" && "bg-primary/15 text-primary")} aria-label="Calendario" title="Calendario"><CalendarDays className="h-4 w-4" /><span className="sr-only">Calendario</span></Button>
          <Button variant="ghost" size="icon" onClick={() => { setPanelMode("trash"); setMobileView("list") }} className={cn("relative h-9 w-9 sm:h-10 sm:w-10", panelMode === "trash" && "bg-primary/15 text-primary")} aria-label={`Cestino, ${trash.length} fogli`} title="Cestino"><Trash2 className="h-4 w-4" /><span className="sr-only">Cestino</span>{trash.length > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-secondary px-1 text-[9px] leading-4 text-secondary-foreground">{trash.length}</span>}</Button>
          <Button variant="ghost" size="icon" onClick={() => applyTheme(theme === "dark" ? "light" : "dark")} className="h-9 w-9 sm:h-10 sm:w-10" aria-label={`Tema ${theme === "dark" ? "scuro" : "chiaro"}; passa al tema ${theme === "dark" ? "chiaro" : "scuro"}`} title={theme === "dark" ? "Tema chiaro" : "Tema scuro"}>{theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}<span className="sr-only">{theme === "dark" ? "Tema chiaro" : "Tema scuro"}</span></Button>
          <DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="sm" className="h-9 w-max shrink-0 gap-1 px-2 sm:h-10 sm:px-3" aria-label={`Operatore attivo: ${operatorName}`} title={`Operatore (${operatorName})`}><UserRound className="h-4 w-4 shrink-0"/><span className="whitespace-nowrap text-xs">{operatorName}</span></Button></DropdownMenuTrigger><DropdownMenuContent align="end" className="w-56"><DropdownMenuItem onSelect={() => { clearLocalOperatorSession(); setOperatorReady(false) }} className="min-h-11 gap-2"><LogOut className="h-4 w-4"/>Cambia operatore</DropdownMenuItem><DropdownMenuItem onSelect={() => { try { setProfileLink(buildSharedOperatorLink()); setProfileLinkMessage(""); setProfileLinkOpen(true) } catch (error) { setProfileLinkMessage(error instanceof Error ? error.message : "Impossibile creare il link."); setProfileLinkOpen(true) } }} className="min-h-11 gap-2"><Share2 className="h-4 w-4"/>Crea link profili</DropdownMenuItem><DropdownMenuSeparator /><DropdownMenuItem disabled={signOutBusy} onSelect={(event) => { event.preventDefault(); void disconnectShopAccount() }} className="min-h-9 text-xs text-muted-foreground focus:text-muted-foreground">Scollega account negozio…</DropdownMenuItem>{signOutError && <p role="alert" className="px-2 pb-2 text-xs text-destructive">{signOutError}</p>}</DropdownMenuContent></DropdownMenu>
          </div>
        </div>
        </div>
      </header>
      <nav aria-label="Categorie" className="flex min-w-0 shrink-0 items-center gap-1 border-b border-border bg-card px-2 py-2 sm:gap-2 sm:px-3 lg:px-6">
        <div className="category-nav-scroll flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-x-auto overscroll-x-contain whitespace-nowrap">
        <Button variant="ghost" size="icon" onClick={() => setDesktopSlipListVisible((prev) => !prev)} className="hidden h-9 w-9 shrink-0 hover:bg-primary/10 sm:inline-flex" aria-label="Mostra o nascondi lista fogli" aria-expanded={desktopSlipListVisible} aria-controls="fernot-slip-list-panel" title={desktopSlipListVisible ? "Nascondi lista" : "Mostra lista"}>{desktopSlipListVisible ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeftOpen className="h-4 w-4" />}</Button>
        <AllCategoryButton selected={activeSidebarShelfId === null} count={allCount} onSelect={() => chooseShelf(null)}
          onCreate={(name) => {
            const id = useStore.getState().addShelf(name)
            if (id) { useStore.getState().setSearchQuery(""); chooseShelf(id) }
            if (id) window.requestAnimationFrame(() => document.getElementById(`fernot-tab-${id}`)?.scrollIntoView({block:"nearest",inline:"nearest"}))
            return id
          }} />
        {shelves.map((shelf) => { const Icon = shelfIcon(shelf.icon); const count = slips.filter((slip) => (shelf.id === "preventivi" ? slip.shelfId === "preventivi" && slip.type === "preventivo" : shelf.id === "note" ? slip.shelfId === "note" || (slip.shelfId === "preventivi" && slip.type === "vuoto") : shelf.id === repairShelfId ? isRepairShelf(slip.shelfId, legacyRepairShelfIds) : slip.shelfId === shelf.id) && !isWorkflowClosed(slip, useStore.getState().slipStatuses, useStore.getState().orderProgress)).length; const selected = activeSidebarShelfId === shelf.id;
          const onSelect = () => chooseShelf(shelf.id)
          const items = <>{shelf.id === "preventivi" || shelf.id === "note" || shelf.id === repairShelfId ? <span aria-hidden="true" className="text-sm leading-none">{shelf.id === "preventivi" ? "📈" : shelf.id === repairShelfId ? "🔧" : "📝"}</span> : <Icon className="h-4 w-4" />}<span>{shelf.name}</span><span className="rounded-full border border-border bg-secondary px-1.5 text-[10px] font-semibold text-secondary-foreground">{count}</span></>
          return shelf.id.startsWith("shelf-")
            ? <CustomCategoryTab key={shelf.id} id={shelf.id} name={shelf.name} selected={selected} onSelect={onSelect}>{items}</CustomCategoryTab>
            : <Button key={shelf.id} id={`fernot-tab-${shelf.id}`} size="sm" variant={selected ? "default" : "outline"} onClick={onSelect}
                className="category-nav-button h-9 shrink-0 gap-1.5 rounded-xl px-2.5 sm:gap-2 sm:px-3">{items}</Button>
        })}
        </div>
      </nav>

      {(syncReadError || syncError) && <div role="status" className="shrink-0 border-b border-amber-500/25 bg-amber-500/10 px-3 py-1 text-xs">
        <span>{syncReadError || syncError}</span>
      </div>}
      {/* Main Content */}
      {panelMode !== "board" && !isSearching ? <div className="min-h-0 flex-1 overflow-hidden"><AgendaView mode={panelMode} onOpenSlip={(slip) => openSlipInShelf(slip.id, slip.shelfId)} /></div> : <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Middle Panel - Slip List */}
        <div
          id="fernot-slip-list-panel"
          className={cn(
            "min-h-0 w-full shrink-0 flex-col border-r border-border bg-card/50 backdrop-blur-sm sm:w-80",
            mobileView === "list" ? "flex" : "hidden",
            desktopSlipListVisible ? "sm:flex" : "sm:hidden"
          )}
        >
          {/* Panel Header */}
          <div className="flex min-w-0 h-14 shrink-0 items-center justify-between gap-2 border-b border-border bg-gradient-to-r from-transparent to-secondary/30 px-3 sm:px-4">
            <div className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="text-lg">{activeShelf?.id === repairShelfId ? "🔧" : activeShelf?.id === "preventivi" ? "📈" : activeShelf?.id === "note" ? "📝" : activeShelf?.icon === "package" ? "📦" : activeShelf?.icon === "users" ? "👥" : "📂"}</span>
              <h2 className="min-w-0 truncate text-sm font-semibold text-foreground">
                {isSearching ? "Risultati in tutte le sezioni" : activeShelf?.name || "Tutti"}
              </h2>
              {isLoading && <span className="text-[10px] text-muted-foreground">Caricamento...</span>}
            </div>
            <div id="fernot-list-actions" className="flex shrink-0 items-center gap-1.5">
            {activeSlipId && !["preventivi", "ordini", "clienti", "note", repairShelfId].includes(activeSidebarShelfId ?? "") && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setMobileView("editor")}
                className="sm:hidden text-primary gap-1"
              >
                Apri
                <ChevronLeft className="h-4 w-4 rotate-180" />
              </Button>
            )}
            </div>
          </div>
          <div className="min-h-0 flex-1">
            <SlipList onSlipSelect={(slip) => {
              if (isSearching) openSlipInShelf(slip.id, slip.shelfId === "preventivi" && slip.type === "vuoto" ? "note" : slip.shelfId)
              else setMobileView("editor")
            }} />
          </div>
        </div>

        {/* Right Panel - Editor */}
        <div
          className={cn(
            "flex-1 flex flex-col min-w-0 bg-gradient-to-br from-card via-card to-secondary/20",
            mobileView !== "editor" && "hidden sm:flex"
          )}
        >
          {/* Mobile: Back button */}
          <div className="flex h-12 items-center justify-between border-b border-border px-4 sm:hidden bg-card/80">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMobileView("list")}
              className="gap-1 text-muted-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
              Indietro
            </Button>
            <span className="truncate text-xs font-medium text-muted-foreground">{activeShelf?.name || "Tutti"}</span>
          </div>
          <div className="flex-1 overflow-hidden">
            <SlipEditor onOpenLinked={(id, shelfId) => openSlipInShelf(id, shelfId)} focusTitleId={focusTitleId} onTitleFocusHandled={(id) => setFocusTitleId((current) => current === id ? null : current)} />
          </div>
        </div>
      </div>}

      {panelMode === "board" && <QuickActions onCreateSuccess={(id, shelfId) => { openSlipInShelf(id, shelfId); setFocusTitleId(id) }} />}

      <Dialog open={profileLinkOpen} onOpenChange={setProfileLinkOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader><DialogTitle>Configura un altro dispositivo</DialogTitle><DialogDescription>Il link contiene solo i nomi dei quattro profili e i loro ID fissi. Non contiene PIN, firme o dati dei fogli. Chiunque riceva il link può importare questa mappa; invialo solo a chi deve usarlo.</DialogDescription></DialogHeader>
          {profileLink ? <div className="space-y-3"><Input aria-label="Link per configurare i profili" readOnly value={profileLink} onFocus={(event) => event.currentTarget.select()} className="min-h-11"/><Button type="button" className="min-h-11 w-full" onClick={async () => { try { await navigator.clipboard.writeText(profileLink); setProfileLinkMessage("Link copiato.") } catch { setProfileLinkMessage("Seleziona il link e copialo manualmente.") } }}>Copia link</Button></div> : <p role="alert" className="text-sm text-destructive">{profileLinkMessage}</p>}
          {profileLinkMessage && profileLink && <p role="status" className="text-sm text-muted-foreground">{profileLinkMessage}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setProfileLinkOpen(false)}>Chiudi</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
