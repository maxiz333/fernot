"use client"

import { useCallback, useEffect, useState } from "react"
import { SlipList } from "@/components/lavagna/slip-list"
import { SlipEditor } from "@/components/lavagna/slip-editor"
import { QuickActions } from "@/components/lavagna/quick-actions"
import { AgendaView } from "@/components/lavagna/agenda-view"
import { SearchBar } from "@/components/lavagna/search-bar"
import { useStore, isWorkflowClosed } from "@/lib/store"
import { cn } from "@/lib/utils"
import { ChevronLeft, PanelLeftClose, PanelLeftOpen, FileText, Package, Users, FolderOpen, Sun, Moon, CalendarCheck2, CalendarDays, Trash2, UserRound, Share2, LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"
import { OperatorGate } from "@/components/lavagna/operator-gate"
import { clearLocalOperatorSession, getLocalOperatorId, getLocalOperatorName, buildSharedOperatorLink, hasPendingSharedOperatorLink } from "@/lib/operator-local"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

export default function LavagnaPage() {
  const { activeSlipId, shelves, activeSidebarShelfId, slips, slipTasks, trash, subscribeToSlips, isLoading } = useStore()
  const [panelMode, setPanelMode] = useState<"board" | "today" | "calendar" | "trash">("board")
  const [mobileView, setMobileView] = useState<"sidebar" | "list" | "editor">("list")
  const [desktopSlipListVisible, setDesktopSlipListVisible] = useState(true)
  const [theme, setTheme] = useState<"light" | "dark">("light")
  const [operatorReady, setOperatorReady] = useState(false)
  const [operatorName, setOperatorName] = useState("")
  const [focusTitleId, setFocusTitleId] = useState<string | null>(null)
  const [profileLink, setProfileLink] = useState("")
  const [profileLinkOpen, setProfileLinkOpen] = useState(false)
  const [profileLinkMessage, setProfileLinkMessage] = useState("")

  const enterWithOperator = useCallback(() => {
    if (hasPendingSharedOperatorLink()) return
    const id = getLocalOperatorId()
    setOperatorName(getLocalOperatorName(id) ?? "Operatore")
    setOperatorReady(Boolean(id))
  }, [])

  useEffect(() => { enterWithOperator() }, [enterWithOperator])

  useEffect(() => {
    const handleSharedProfileLink = () => {
      if (hasPendingSharedOperatorLink()) setOperatorReady(false)
    }
    window.addEventListener("hashchange", handleSharedProfileLink)
    return () => window.removeEventListener("hashchange", handleSharedProfileLink)
  }, [])

  const activeShelf = shelves.find((s) => s.id === activeSidebarShelfId)
  const today = new Date()
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`
  const todayCount = slips.filter((slip) => {
    const task = slipTasks[slip.id]
    return task?.dueDate && task.dueDate <= todayKey && !task.isDone
  }).length + slips.filter((slip) => slip.isUrgent && !slipTasks[slip.id]?.dueDate).length
  const chooseShelf = (shelfId: string | null) => {
    useStore.getState().setActiveSidebarShelf(shelfId)
    setPanelMode("board")
    setMobileView("list")
    setDesktopSlipListVisible(true)
  }
  const shelfIcon = (icon?: string) => icon === "file-text" ? FileText : icon === "package" ? Package : icon === "users" ? Users : icon === "sticky-note" ? FileText : FolderOpen
  const primaryShelves = shelves.filter((shelf) => ["preventivi", "ordini", "clienti", "note"].includes(shelf.id))

  const applyTheme = (next: "light" | "dark") => {
    setTheme(next)
    document.documentElement.classList.toggle("dark", next === "dark")
    try { window.localStorage.setItem("fernot-theme", next) } catch { /* storage can be unavailable */ }
  }

  const openSlipInShelf = (id: string, shelfId: string) => {
    setFocusTitleId(null)
    useStore.getState().setActiveSidebarShelf(shelfId)
    useStore.getState().setActiveSlip(id)
    setPanelMode("board")
    setDesktopSlipListVisible(true)
    setMobileView("editor")
  }

  useEffect(() => {
