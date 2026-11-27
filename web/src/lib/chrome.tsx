import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Dashboard top bar: pages set their breadcrumb trail and can portal action
// buttons into the bar's right-hand slot.

export interface Crumb {
  label: string
  to?: string
}

interface ChromeState {
  crumbs: Crumb[]
  setCrumbs: (c: Crumb[]) => void
  actionsEl: HTMLElement | null
  setActionsEl: (el: HTMLElement | null) => void
}

const ChromeContext = createContext<ChromeState | null>(null)

export function ChromeProvider({ children }: { children: ReactNode }) {
  const [crumbs, setCrumbs] = useState<Crumb[]>([])
  const [actionsEl, setActionsEl] = useState<HTMLElement | null>(null)
  return <ChromeContext.Provider value={{ crumbs, setCrumbs, actionsEl, setActionsEl }}>{children}</ChromeContext.Provider>
}

export function useChrome() {
  const ctx = useContext(ChromeContext)
  if (!ctx) throw new Error('useChrome outside ChromeProvider')
  return ctx
}

/** Set the breadcrumb trail for the current page. */
export function useCrumbs(crumbs: Crumb[]) {
  const { setCrumbs } = useChrome()
  const key = JSON.stringify(crumbs)
  useEffect(() => {
    setCrumbs(JSON.parse(key) as Crumb[])
  }, [key, setCrumbs])
}

/** Render children into the top bar's action slot. */
export function TopbarActions({ children }: { children: ReactNode }) {
  const { actionsEl } = useChrome()
  return actionsEl ? createPortal(children, actionsEl) : null
}
