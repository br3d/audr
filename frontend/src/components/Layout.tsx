import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  IconGrid,
  IconWallet,
  IconClock,
  IconActivity,
  IconZap,
  IconNews,
  IconKey,
  IconPlug,
  IconChat,
  IconSettings,
  IconSun,
  IconMoon,
  IconSignOut,
  IconUser,
  IconMenu,
} from './Icons'
import { BrandMark } from './Logo'
import AlertsBell from './AlertsBell'
import { VERSION_LABEL, VERSION_TITLE } from '../version'

// ---- Theme context ----

type Theme = 'dark' | 'light'

const ThemeCtx = createContext<{ theme: Theme; toggle: () => void }>({
  theme: 'dark',
  toggle: () => {},
})

export function useTheme() {
  return useContext(ThemeCtx)
}

// ---- Page types ----

export const MAIN_PAGES = [
  'dashboard',
  'wallets',
  'assets',
  'events',
  'news',
  'connections',
  'schedules',
  'status',
  'account',
  'api-tokens',
  'assistant',
] as const

export type MainPage = (typeof MAIN_PAGES)[number]

// ---- Nav config ----

type NavItem = { page: MainPage; label: string; Icon: React.FC<React.SVGProps<SVGSVGElement>> }

type NavGroup = { key: 'portfolio' | 'system'; label: string; items: NavItem[] }

const NAV_GROUPS: NavGroup[] = [
  {
    key: 'portfolio',
    label: 'Portfolio',
    items: [
      { page: 'dashboard', label: 'Dashboard', Icon: IconGrid },
      { page: 'wallets', label: 'Wallets', Icon: IconWallet },
      // AUD-408: Assets is a maintenance registry (exclusions, decimals conflicts,
      // manual contracts), not a portfolio view. It stays routable at #/assets and
      // is reached from the Dashboard links, but it no longer takes a nav slot.
      { page: 'events', label: 'Events', Icon: IconZap },
      { page: 'news', label: 'News', Icon: IconNews },
      { page: 'assistant', label: 'AI assistant', Icon: IconChat },
    ],
  },
  {
    key: 'system',
    label: 'System',
    items: [
      { page: 'schedules', label: 'Schedules', Icon: IconClock },
      { page: 'status', label: 'Status', Icon: IconActivity },
      { page: 'connections', label: 'Connections', Icon: IconPlug },
      { page: 'account', label: 'Account & Data', Icon: IconSettings },
      { page: 'api-tokens', label: 'API Tokens', Icon: IconKey },
    ],
  },
]

const PAGE_TITLES: Record<MainPage, string> = {
  dashboard: 'Overview',
  wallets: 'Wallets',
  assets: 'Assets',
  events: 'Events',
  news: 'News',
  connections: 'Connections',
  schedules: 'Schedules',
  status: 'Status',
  account: 'Account & Data',
  'api-tokens': 'API Tokens',
  assistant: 'AI assistant',
}

// ---- User menu ----

interface UserMenuProps {
  onOpenAccount: () => void
  onSignOut: () => void
}

function UserMenu({ onOpenAccount, onSignOut }: UserMenuProps) {
  const { theme, toggle } = useTheme()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return

    function handlePointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div className="user-menu" ref={rootRef}>
      <button
        type="button"
        className="avatar-button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
      >
        <IconUser className="avatar-button-icon" />
      </button>
      {open && (
        <div className="user-menu-dropdown" role="menu">
          <button
            type="button"
            className="user-menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onOpenAccount()
            }}
          >
            <IconSettings className="nav-item-icon" />
            <span>Account &amp; Data</span>
          </button>
          {/* AUD-972: the topbar theme button is hidden on phones, so the
              switch moves in here. CSS shows this item only on narrow screens. */}
          <button
            type="button"
            className="user-menu-item user-menu-item-mobile"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              toggle()
            }}
          >
            {theme === 'dark' ? (
              <IconSun className="nav-item-icon" />
            ) : (
              <IconMoon className="nav-item-icon" />
            )}
            <span>{theme === 'dark' ? 'Light theme' : 'Dark theme'}</span>
          </button>
          <button
            type="button"
            className="user-menu-item"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onSignOut()
            }}
          >
            <IconSignOut className="nav-item-icon" />
            <span>Sign out</span>
          </button>
        </div>
      )}
    </div>
  )
}

// ---- Layout component ----

interface LayoutProps {
  page: MainPage
  setPage: (page: MainPage) => void
  onSignOut: () => void
  children: ReactNode
}

export default function Layout({ page, setPage, onSignOut, children }: LayoutProps) {
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      return (localStorage.getItem('folio-theme') as Theme) ?? 'dark'
    } catch {
      return 'dark'
    }
  })

  useEffect(() => {
    document.documentElement.dataset.theme = theme === 'light' ? 'light' : ''
    try {
      localStorage.setItem('folio-theme', theme)
    } catch {
      // ignore
    }
  }, [theme])

  function toggle() {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'))
  }

  // AUD-972: on narrow screens the sidebar is an off-canvas drawer. The state
  // only matters there — on desktop the CSS ignores `.sidebar-open`.
  const [navOpen, setNavOpen] = useState(false)

  useEffect(() => {
    if (!navOpen) return
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setNavOpen(false)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [navOpen])

  function go(p: MainPage) {
    setNavOpen(false)
    setPage(p)
  }

  return (
    <ThemeCtx.Provider value={{ theme, toggle }}>
      <div className={`app-shell${navOpen ? ' nav-open' : ''}`}>
        {navOpen && <div className="sidebar-backdrop" aria-hidden="true" onClick={() => setNavOpen(false)} />}
        <aside
          id="main-navigation"
          className={`sidebar${navOpen ? ' sidebar-open' : ''}`}
          role="navigation"
          aria-label="Main navigation"
        >
          <div className="sidebar-brand">
            <BrandMark label={null} />
            <span className="sidebar-brand-name">audr</span>
          </div>

          <div className="space-card">
            <span className="space-card-name">Personal portfolio</span>
            <span className="space-card-type">Local space</span>
          </div>

          <nav className="sidebar-nav">
            {NAV_GROUPS.map((group) => (
              <div
                key={group.key}
                className={`nav-group${group.key === 'system' ? ' nav-group-secondary' : ''}`}
              >
                <span className="nav-section-label">{group.label}</span>
                {group.items.map(({ page: p, label, Icon }) => (
                  <button
                    key={p}
                    type="button"
                    className={`nav-item${page === p ? ' active' : ''}`}
                    onClick={() => go(p)}
                    aria-current={page === p ? 'page' : undefined}
                  >
                    <Icon className="nav-item-icon" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="sidebar-footer">
            <span className="sidebar-status">
              <span className="status-dot status-dot-ok" />
              Self-hosted · your data stays yours
            </span>
            {/* AUD-407: bottom-left build identity. Baked into the bundle, so
                it renders even when the API is down. */}
            <span className="sidebar-version" title={VERSION_TITLE} data-testid="app-version">
              {VERSION_LABEL}
            </span>
          </div>
        </aside>

        <div className="main-panel">
          <header className="topbar">
            <button
              type="button"
              className="topbar-menu-btn"
              onClick={() => setNavOpen((o) => !o)}
              aria-label={navOpen ? 'Close navigation' : 'Open navigation'}
              aria-expanded={navOpen}
              aria-controls="main-navigation"
            >
              <IconMenu width={20} height={20} />
            </button>
            <h1 className="topbar-title">{PAGE_TITLES[page]}</h1>
            <div className="topbar-actions">
              <AlertsBell />
              <button
                type="button"
                className="theme-toggle"
                onClick={toggle}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
              >
                {theme === 'dark' ? <IconSun width={17} height={17} /> : <IconMoon width={17} height={17} />}
              </button>
              <UserMenu onOpenAccount={() => go('account')} onSignOut={onSignOut} />
            </div>
          </header>

          <main className="page-content">{children}</main>
        </div>
      </div>
    </ThemeCtx.Provider>
  )
}
