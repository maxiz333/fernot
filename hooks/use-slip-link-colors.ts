"use client"

import { useMemo } from "react"
import { useStore } from "@/lib/store"
import { getSlipLinkColors } from "@/lib/slip-link-colors"

export function useSlipLinkColors() {
  const slips = useStore((state) => state.slips)
  const links = useStore((state) => state.slipLinks)
  return useMemo(() => getSlipLinkColors(slips, links), [slips, links])
}
