import { useEffect, useRef, useState } from 'react'

export interface ActionMenuItem {
  label: string
  onSelect: () => void
  /** Accessible name when the visible label alone is ambiguous across rows. */
  ariaLabel?: string
  /** Destructive items (Delete) get the danger hover; everything else stays neutral. */
  danger?: boolean
  disabled?: boolean
}

/**
 * AUD-975: the ⋯ secondary-actions menu for cards and rows. Same look and
 * dismissal rules as the AUD-973 holdings row menu (outside click / Escape),
 * but with a list of items so a card can tuck rename / stop / delete away
 * behind one always-visible trigger.
 */
export default function ActionMenu({
  items,
  triggerLabel,
  disabled = false,
}: {
  items: ActionMenuItem[]
  triggerLabel: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    function handlePointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="row-menu" ref={rootRef}>
      <button
        type="button"
        className="btn btn-sm btn-ghost row-menu-trigger"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={triggerLabel}
      >
        ⋯
      </button>
      {open && (
        <div className="row-menu-dropdown" role="menu">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`row-menu-item ${item.danger ? '' : 'row-menu-item-neutral'}`}
              role="menuitem"
              aria-label={item.ariaLabel}
              disabled={item.disabled}
              onClick={() => {
                setOpen(false)
                item.onSelect()
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
