import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

// Modal dialog on the native <dialog> element: the browser handles focus
// trapping, Escape to close and the backdrop. Optional submenu down the left
// (a row of tabs on phones) for dialogs with several sections.

export function Dialog({
  open,
  onClose,
  title,
  size = 'lg',
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  /** sm: confirmations. lg: settings and other multi-section dialogs. */
  size?: 'sm' | 'lg'
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog
      ref={ref}
      // React passes a nested dialog's close event up to this one, so only react to our own.
      onClose={(e) => {
        if (e.target === ref.current) onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose() // click on the backdrop
      }}
      aria-label={title}
      className={`m-auto ${size === 'sm' ? 'w-[min(28rem,calc(100vw-2rem))]' : 'w-[min(56rem,calc(100vw-2rem))]'} max-w-none rounded-2xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/60`}
    >
      <div className="flex items-center justify-between gap-4 border-b border-line px-5 py-3.5">
        <h2 className="text-base font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="rounded-md p-1.5 text-ink-3 hover:bg-surface-2 hover:text-ink" aria-label="Close">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {open && children}
    </dialog>
  )
}

export function DialogSections<T extends string>({
  value,
  onChange,
  items,
  children,
}: {
  value: T
  onChange: (v: T) => void
  items: Array<{ id: T; label: string; icon?: ReactNode }>
  children: ReactNode
}) {
  return (
    <div className="flex max-h-[min(40rem,calc(100vh-8rem))] flex-col sm:flex-row">
      <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line p-2 sm:w-48 sm:flex-col sm:border-r sm:border-b-0" aria-label="Settings sections">
        {items.map((it) => (
          <button
            key={it.id}
            type="button"
            onClick={() => onChange(it.id)}
            aria-current={it.id === value ? 'page' : undefined}
            className={`flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${it.id === value ? 'bg-surface-2 font-medium text-ink' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
          >
            {it.icon}
            {it.label}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto p-5">{children}</div>
    </div>
  )
}
