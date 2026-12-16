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
import { ChevronLeft, PanelLeftClose, PanelLeftOpen, FileText, Package, Users, FolderOpen, Sun, Moon, CalendarCheck2, CalendarDays, Trash2, UserRound, Share2, LogOut, Wrench, Link2, ShieldOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { OperatorGate } from "@/components/lavagna/operator-gate"
import { AuthGate } from "@/components/lavagna/auth-gate"
import { auth, authReady } from "@/lib/firebase"
import {
  clearLocalOperatorSession,
  getLocalOperatorId,
  getLocalOperatorName,
  buildSharedOperatorLink,
  hasPendingSharedOperatorLink,
  readLocalOperators,
} from "@/lib/operator-local"
import {
  clearInviteHash,
  createDeviceInviteLink,
  deviceRegistrationExists,
  hasPendingInviteLink,
  hasPendingOwnerEmailLink,
  isShopOwner,
  revokeAllJoinedDevices,
} from "@/lib/shop-access"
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
  const [accessOk, setAccessOk] = useState(false)
  const [operatorReady, setOperatorReady] = useState(false)
  const [syncAttempt, setSyncAttempt] = useState(0)
  const [operatorName, setOperatorName] = useState("")
  const [focusTitleId, setFocusTitleId] = useState<string | null>(null)
  const [shareLink, setShareLink] = useState("")
  const [shareTitle, setShareTitle] = useState("Link")
  const [shareDescription, setShareDescription] = useState("")
  const [shareOpen, setShareOpen] = useState(false)
  const [shareMessage, setShareMessage] = useState("")
  const [ownerBusy, setOwnerBusy] = useState(false)
  const [ownerError, setOwnerError] = useState("")

  const ownerMode = isShopOwner(shopUser)

  const enterWithOperator = useCallback(() => {
    if (hasPendingSharedOperatorLink() || hasPendingInviteLink()) return
    const id = getLocalOperatorId()
    setOperatorName(getLocalOperatorName(id) ?? "Operatore")
    setOperatorReady(Boolean(id))
  }, [])

  const refreshAccess = useCallback(async () => {
    const user = auth.currentUser
    setShopUser(user)
    setAuthChecked(true)
    if (!user) {
      setAccessOk(false)
      setOperatorReady(false)
      setOperatorName("")
      return
    }
    if (isShopOwner(user)) {
      setAccessOk(true)
      enterWithOperator()
      return
    }
    try {
      const joined = await deviceRegistrationExists(user.uid)
      setAccessOk(joined)
      if (joined) enterWithOperator()
      else {
        clearLocalOperatorSession()
        setOperatorReady(false)
      }
    } catch {
      setAccessOk(false)
    }
  }, [enterWithOperator])

  useEffect(() => {
    let unsubscribe = () => {}
    let cancelled = false
    void authReady.then(() => {
      if (cancelled) return
      unsubscribe = onAuthStateChanged(auth, (user) => {
        void (async () => {
          setShopUser(user)
          setOwnerError("")
          if (!user) {
            clearLocalOperatorSession()
            setOperatorReady(false)
            setOperatorName("")
            setAccessOk(false)
            setAuthChecked(true)
            return
          }

          if (isShopOwner(user)) {
            setAccessOk(true)
            setAuthChecked(true)
            if (hasPendingInviteLink() || hasPendingSharedOperatorLink()) {
              setOperatorReady(false)
              return
            }
            const id = getLocalOperatorId()
            setOperatorName(getLocalOperatorName(id) ?? "Operatore")
            setOperatorReady(Boolean(id))
            return
          }

          // Invite join or owner email-link completion is in progress: AuthGate handles it.
          if (hasPendingInviteLink() || hasPendingOwnerEmailLink()) {
            setAccessOk(false)
            setOperatorReady(false)
            setAuthChecked(true)
            return
          }

          try {
            const joined = await deviceRegistrationExists(user.uid)
            if (cancelled) return
            if (!joined) {
              clearLocalOperatorSession()
              setOperatorReady(false)
              setAccessOk(false)
              await signOut(auth)
              setAuthChecked(true)
              return
            }
            setAccessOk(true)
            setAuthChecked(true)
            if (hasPendingSharedOperatorLink()) {
              setOperatorReady(false)
              return
            }
            const id = getLocalOperatorId()
            setOperatorName(getLocalOperatorName(id) ?? "Operatore")
            setOperatorReady(Boolean(id))
          } catch {
            if (cancelled) return
            setAccessOk(false)
            setAuthChecked(true)
          }
        })()
      })
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    const handleSharedProfileLink = () => {
      if (hasPendingSharedOperatorLink() || hasPendingInviteLink()) setOperatorReady(false)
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
    if (!accessOk || !operatorReady) return
    const unsubscribe = subscribeToSlips()
    return () => unsubscribe()
  }, [subscribeToSlips, accessOk, operatorReady, syncAttempt])

  useEffect(() => {
    if (!accessOk || !operatorReady) return
    const retryLocalEdits = () => setSyncAttempt((value) => value + 1)
    window.addEventListener("online", retryLocalEdits)
    return () => window.removeEventListener("online", retryLocalEdits)
  }, [accessOk, operatorReady])

  useEffect(() => {
    try { applyTheme(window.localStorage.getItem("fernot-theme") === "dark" ? "dark" : "light") }
    catch { applyTheme("light") }
  }, [])

  const disconnectDevice = async () => {
    if (ownerBusy) return
    setOwnerError("")
    setOwnerBusy(true)
    try {
      clearLocalOperatorSession()
      setOperatorReady(false)
      setAccessOk(false)
      await signOut(auth)
    } catch {
      setOwnerError("Uscita non riuscita. Riprova.")
    } finally {
      setOwnerBusy(false)
    }
  }

  const openInviteLink = async () => {
    if (ownerBusy) return
    setOwnerBusy(true)
    setOwnerError("")
    try {
      const link = await createDeviceInviteLink(readLocalOperators().map(({ id, name }) => ({ id, name })))
      setShareTitle("Link di accesso dispositivi")
      setShareDescription("Invia questo link allo staff. Chi lo apre collega il dispositivo (senza email/password), importa i nomi operatori e poi sceglie il proprio profilo. Rigenerarlo invalida i link precedenti per i dispositivi nuovi.")
      setShareLink(link)
      setShareMessage("")
      setShareOpen(true)
    } catch (error) {
      setShareTitle("Link di accesso dispositivi")
      setShareDescription("")
      setShareLink("")
      setShareMessage(error instanceof Error ? error.message : "Impossibile creare il link.")
      setShareOpen(true)
    } finally {
      setOwnerBusy(false)
    }
  }

  const openProfileLink = () => {
    try {
      setShareTitle("Link profili operatori")
      setShareDescription("Aggiorna solo i nomi/ID operatori su un dispositivo già collegato. Non concede l’accesso al database.")
      setShareLink(buildSharedOperatorLink())
      setShareMessage("")
      setShareOpen(true)
    } catch (error) {
      setShareTitle("Link profili operatori")
      setShareDescription("")
      setShareLink("")
      setShareMessage(error instanceof Error ? error.message : "Impossibile creare il link.")
      setShareOpen(true)
    }
  }

  const revokeDevices = async () => {
    if (ownerBusy) return
    if (!window.confirm("Revocare tutti i dispositivi staff? Dovranno riaprire un nuovo link di accesso. I dati dei fogli non vengono cancellati.")) return
    setOwnerBusy(true)
    setOwnerError("")
    try {
      const count = await revokeAllJoinedDevices()
      setOwnerError(count ? `Revocati ${count} dispositivi.` : "Nessun dispositivo da revocare.")
    } catch (error) {
      setOwnerError(error instanceof Error ? error.message : "Revoca non riuscita.")
    } finally {
      setOwnerBusy(false)
    }
  }

  if (!authChecked) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background p-4 text-foreground">
        <p className="text-sm text-muted-foreground" role="status">Caricamento…</p>
      </main>
    )
  }

  // Owner devices ignore staff invite hashes (invite is for anonymous join only).
  if (ownerMode && hasPendingInviteLink()) clearInviteHash()

  if (!accessOk || (!ownerMode && hasPendingInviteLink())) {
    return <AuthGate onReady={() => { void refreshAccess() }} />
  }

  if (!operatorReady) return <OperatorGate onReady={enterWithOperator} />

  return (
    <div className="flex h-dvh flex-col overflow-x-clip bg-background">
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
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-9 w-max shrink-0 gap-1 px-2 sm:h-10 sm:px-3" aria-label={`Operatore attivo: ${operatorName}`} title={`Operatore (${operatorName})`}>
                <UserRound className="h-4 w-4 shrink-0"/><span className="whitespace-nowrap text-xs">{operatorName}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onSelect={() => { clearLocalOperatorSession(); setOperatorReady(false) }} className="min-h-11 gap-2"><LogOut className="h-4 w-4"/>Cambia operatore</DropdownMenuItem>
              <DropdownMenuItem onSelect={openProfileLink} className="min-h-11 gap-2"><Share2 className="h-4 w-4"/>Crea link profili</DropdownMenuItem>
              {ownerMode && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={ownerBusy} onSelect={(event) => { event.preventDefault(); void openInviteLink() }} className="min-h-11 gap-2 text-xs">
                    <Link2 className="h-4 w-4"/>Link di accesso dispositivi…
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={ownerBusy} onSelect={(event) => { event.preventDefault(); void revokeDevices() }} className="min-h-11 gap-2 text-xs text-muted-foreground focus:text-muted-foreground">
                    <ShieldOff className="h-4 w-4"/>Revoca tutti i dispositivi…
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={ownerBusy} onSelect={(event) => { event.preventDefault(); void disconnectDevice() }} className="min-h-9 text-xs text-muted-foreground focus:text-muted-foreground">
                Scollega questo dispositivo…
              </DropdownMenuItem>
              {ownerError && <p role="status" className="px-2 pb-2 text-xs text-muted-foreground">{ownerError}</p>}
            </DropdownMenuContent>
          </DropdownMenu>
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
      {panelMode !== "board" && !isSearching ? <div className="min-h-0 flex-1 overflow-hidden"><AgendaView mode={panelMode} onOpenSlip={(slip) => openSlipInShelf(slip.id, slip.shelfId)} /></div> : <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          id="fernot-slip-list-panel"
          className={cn(
            "min-h-0 w-full shrink-0 flex-col border-r border-border bg-card/50 backdrop-blur-sm sm:w-80",
            mobileView === "list" ? "flex" : "hidden",
            desktopSlipListVisible ? "sm:flex" : "sm:hidden"
          )}
        >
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
              <Button variant="ghost" size="sm" onClick={() => setMobileView("editor")} className="sm:hidden text-primary gap-1">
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

        <div className={cn("flex-1 flex flex-col min-w-0 bg-gradient-to-br from-card via-card to-secondary/20", mobileView !== "editor" && "hidden sm:flex")}>
          <div className="flex h-12 items-center justify-between border-b border-border px-4 sm:hidden bg-card/80">
            <Button variant="ghost" size="sm" onClick={() => setMobileView("list")} className="gap-1 text-muted-foreground">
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

      <Dialog open={shareOpen} onOpenChange={setShareOpen}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>{shareTitle}</DialogTitle>
            {shareDescription && <DialogDescription>{shareDescription}</DialogDescription>}
          </DialogHeader>
          {shareLink ? (
            <div className="space-y-3">
              <Input aria-label={shareTitle} readOnly value={shareLink} onFocus={(event) => event.currentTarget.select()} className="min-h-11"/>
              <Button type="button" className="min-h-11 w-full" onClick={async () => {
                try { await navigator.clipboard.writeText(shareLink); setShareMessage("Link copiato.") }
                catch { setShareMessage("Seleziona il link e copialo manualmente.") }
              }}>Copia link</Button>
            </div>
          ) : <p role="alert" className="text-sm text-destructive">{shareMessage}</p>}
          {shareMessage && shareLink && <p role="status" className="text-sm text-muted-foreground">{shareMessage}</p>}
          <DialogFooter><Button type="button" variant="outline" onClick={() => setShareOpen(false)}>Chiudi</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
