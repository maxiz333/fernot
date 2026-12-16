import type { CSSProperties } from "react"
import { slipLinkPalette, type SlipLinkColor } from "@/lib/slip-link-colors"
import { cn } from "@/lib/utils"

const categoryEmoji: Record<string, string> = { ordini: "📦", preventivi: "📈", note: "📝", clienti: "👥", riparazioni: "🔧" }
const fallbackEmoji: Record<string, string> = { package: "📦", users: "👥", folder: "📁", wrench: "🔧" }

export function SlipIcon({ shelfId, shelfIcon, linkColor, className }: {
  shelfId: string
  shelfIcon?: string
  linkColor?: SlipLinkColor
  className?: string
}) {
  const emoji = categoryEmoji[shelfId] ?? (shelfIcon && (fallbackEmoji[shelfIcon] ?? (/\p{Extended_Pictographic}/u.test(shelfIcon) ? shelfIcon : null))) ?? "📁"
  const color = linkColor ? slipLinkPalette[linkColor.paletteIndex] : null
  return <span
    className={cn("relative inline-flex size-10 shrink-0 items-center justify-center rounded-full text-lg", color && "fernot-slip-linked-icon", className)}
    style={color ? { "--slip-link-light": color[1], "--slip-link-dark": color[2] } as CSSProperties : undefined}
    data-link-color={linkColor?.paletteIndex}
    data-link-cycle={linkColor?.cycle}
    title={color ? `Fogli collegati · ${color[0]}${linkColor?.cycle ? ` ${linkColor.cycle + 1}` : ""}` : undefined}
  >
    <span aria-hidden="true">{emoji || "📁"}</span>
    {color && <span className="sr-only">Foglio collegato · {color[0]}</span>}
    {Boolean(linkColor?.cycle) && <span aria-hidden="true" className="fernot-slip-linked-cycle">{linkColor!.cycle + 1}</span>}
  </span>
}
