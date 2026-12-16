import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Ellipsis, Folder, Moon, Pencil, Settings, Sun, Wrench } from 'lucide-react'
import { initialsOf, signOutUser } from '../../../shared/session.js'
import { currentTheme, setTheme } from '../../../shared/tool-chrome.js'
import Icon from './Icon.jsx'
import { serviceTools, groupStyle, serviceGroupOf } from './tools.js'
import { openSearch } from './Palette.jsx'
import { EVENT, KEY, badgeText, readAll } from '../../../shared/badges.js'
import { NAV, byId, available, useToolbarLayout, clean } from './toolbar-layout.js'
import { isFolder } from './toolbar-ops.js'
import ToolbarEditor from './ToolbarEditor.jsx'
import { Toast, useToast } from './ui.jsx'

/** A section's count of things needing you (shared/badges.js), kept up to date across this browser's tabs. */
function useBadge(id) {
  const [n, setN] = useState(() => readAll()[id] || 0)
  useEffect(() => {
    const update = () => setN(readAll()[id] || 0)
    const other = (e) => { if (e.key === KEY) update() }
    window.addEventListener(EVENT, update)
    window.addEventListener('storage', other)
    update()
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('storage', other) }
  }, [id])
  return n
}

/** The red count on a section's tab (old: the demo tracker's tab badge). */
function TabBadge({ id }) {
  const n = useBadge(id)
  const label = id === 'asks' ? `, ${n} with news you haven’t read` : id === 'enquiries' ? `, ${n} new website enquir${n === 1 ? 'y' : 'ies'} to pick up` : `, ${n} need${n === 1 ? 's' : ''} you`
  return n > 0 ? <span className="tab-badge" aria-label={label} title={id === 'asks' ? 'Asks with news you haven’t read' : id === 'enquiries' ? 'Website enquiries nobody has picked up yet' : undefined}>{badgeText(n)}</span> : null
}

/** The search box: opens the one search (Palette.jsx), the same as Ctrl+K. */
function SearchButton() {
  return (
    <button type="button" className="search search-trigger" onClick={() => openSearch()} aria-label="Search (Ctrl K)" aria-haspopup="dialog">
      <Icon name="search" size={16} className="search-icon" />
      <span className="search-trigger-text">Search</span>
      <kbd className="search-kbd">{isMac ? '⌘' : 'Ctrl'} K</kbd>
    </button>
  )
}
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

function Account({ user, compact = false }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)

  useEffect(() => {
    const close = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])

  return (
    <div className="account" ref={box}>
      <button className="account-btn" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="menu" aria-label={`Account: ${user.displayName || user.email} (sign out)`}>
        <span className="avatar">{initialsOf(user)}</span>
        {!compact && (
          <span className="account-text wide-only">
            <span className="account-name">{user.displayName || user.email}</span>
            <span className="caption">{user.email}</span>
          </span>
        )}
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className={compact ? 'menu-head menu-head-always' : 'menu-head narrow-only'}>
            <span className="account-name">{user.displayName || user.email}</span>
            <span className="caption">{user.email}</span>
          </div>
          <a className="menu-item" role="menuitem" href="/#/people/me" onClick={() => setOpen(false)}>
            <Icon name="user" size={16} /> My profile
          </a>
          <a className="menu-item" role="menuitem" href="/settings/" onClick={() => setOpen(false)}>
            <Icon name="settings" size={16} /> Settings
          </a>
          <button className="menu-item" role="menuitem" onClick={() => signOutUser()}>
            <Icon name="log-out" size={16} /> Sign out
          </button>
        </div>
      )}
    </div>
  )
}

/** Light/dark, the same choice as in every tool (shared/tool-chrome.js). Both
    icons render and CSS shows one, so it's right on the first paint. */
function ThemeButton() {
  const [, redraw] = useState(0)
  const next = currentTheme() === 'dark' ? 'light' : 'dark'
  return (
    <button type="button" className="icon-btn theme-btn wide-only" aria-label={`Switch to ${next} mode`} title={`Switch to ${next} mode`}
      onClick={() => { setTheme(next); redraw(n => n + 1) }}>
      <Moon className="moon" size={20} aria-hidden="true" />
      <Sun className="sun" size={20} aria-hidden="true" />
    </button>
  )
}

/** A tab that opens a drop-down on hover or click: the Service menu, and each folder on someone's toolbar. */
function TabMenu({ on, label, glyph, children }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  const timer = useRef(0), pointer = useRef('mouse')
  useEffect(() => {
    if (!open) return undefined
    const close = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const hold = () => { clearTimeout(timer.current); setOpen(true) }
  const leave = () => { clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(false), 150) }
  return (
    <div className="nav-menu" ref={box} onPointerEnter={e => { if (e.pointerType === 'mouse') hold() }} onPointerLeave={e => { if (e.pointerType === 'mouse') leave() }}>
      <button type="button" className={`nav-tab nav-tab-btn ${on ? 'on' : ''}`} aria-expanded={open} aria-haspopup="menu"
        onPointerDown={e => { pointer.current = e.pointerType }}
        onClick={() => setOpen(o => (pointer.current === 'mouse' ? true : !o))}>
        {glyph}{label} <ChevronDown size={14} aria-hidden="true" className="nav-caret" />
      </button>
      {open && <div className="menu nav-dropdown" role="menu">{children(() => setOpen(false))}</div>}
    </div>
  )
}

/** The Service tab: the service tools (Service orders, Ansur reports, PDF Editor, Simpro sync, PM Schedule). */
function ServiceMenu({ on }) {
  return (
    <TabMenu on={on} label="Service">
      {close => (
        <>
          <a className="menu-item" role="menuitem" href="/service/" onClick={close}>
            <Icon name="wrench" size={16} /> All service tools
          </a>
          {serviceTools.map((t, i) => (
            // In colour groups (tools.js): the first tool of each group has a little space above it.
            <a key={t.id} className={`menu-item svc-item${i && serviceGroupOf(t.id) !== serviceGroupOf(serviceTools[i - 1].id) ? ' svc-start' : ''}`} role="menuitem" href={t.link} style={groupStyle(t.id)} title={serviceGroupOf(t.id).name} onClick={close}>
              <Icon name={t.icon} size={16} /> {t.short || t.name}
            </a>
          ))}
        </>
      )}
    </TabMenu>
  )
}

const EntryGlyph = ({ e, size }) => (e.Glyph ? <e.Glyph size={size} aria-hidden="true" /> : <Icon name={e.icon || 'link'} size={size} />)
const linkProps = e => (e.tab ? { target: '_blank', rel: 'noopener' } : {})

/** One person's own tabs (toolbar-layout.js): the hub's tabs, any tool they put there, and their folders. */
function NavTabs({ items, page, enquiries }) {
  return (
    <nav className="nav-tabs wide-only" aria-label="Hub">
      {items.map((it, i) => {
        if (isFolder(it)) {
          const kids = it.items.filter(id => available(id, { enquiries })).map(id => byId.get(id))
          if (!kids.length) return null
          return (
            <TabMenu key={'f' + i} on={kids.some(k => k.id === page)} label={it.folder} glyph={<Folder size={15} aria-hidden="true" className="nav-folder" />}>
              {close => kids.map(k => (
                <a key={k.id} className="menu-item" role="menuitem" href={k.href} {...linkProps(k)} onClick={close}>
                  <EntryGlyph e={k} size={16} /> {k.label}
                </a>
              ))}
            </TabMenu>
          )
        }
        if (!available(it, { enquiries })) return null
        if (it === 'service') return <ServiceMenu key={it} on={page === 'service'} />
        const e = byId.get(it)
        return <a key={it} href={e.href} {...linkProps(e)} className={`nav-tab ${page === it ? 'on' : ''}`} aria-current={page === it ? 'page' : undefined}>{e.label}<TabBadge id={it} /></a>
      })}
    </nav>
  )
}

// `search={false}` on Home, where the hero has the search box instead (and
// Ctrl+K still opens the one search).
// All '/#/…', so switching between them stays on the page. A plain '/' from
// '/#/people' is a new page load: a white screen and signing-in check again.
// Phones: the sections used most on a phone as bottom tabs; the rest, and
// Settings, under More. Projects is mostly used at a desk.
const BAR = ['home', 'schedule', 'asks', 'equipment']
// Service: on a laptop a drop-down of the service tools (and "All service tools"); on a phone one entry under More that opens the Service page.
const MORE = [...NAV.filter(([id]) => !BAR.includes(id) && id !== 'service'),
  ['service', 'Service', '/service/', Wrench], ['settings', 'Settings', '/settings/', Settings]]

function BottomNav({ page, enquiries }) {
  const [open, setOpen] = useState(false)
  const box = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = e => { if (!box.current?.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const more = MORE.filter(([id]) => id !== 'enquiries' || enquiries)
  const inMore = more.some(([id]) => id === page)
  return (
    <nav className="bottom-nav" aria-label="Sections" ref={box}>
      {NAV.filter(([id]) => BAR.includes(id)).map(([id, label, href, Glyph]) => (
        <a key={id} href={href} className={`bottom-tab ${page === id ? 'on' : ''}`} aria-current={page === id ? 'page' : undefined}>
          <span className="bottom-tab-icon"><Glyph size={22} aria-hidden="true" /><TabBadge id={id} /></span>
          <span>{label}</span>
        </a>
      ))}
      <button type="button" className={`bottom-tab ${inMore || open ? 'on' : ''}`} aria-expanded={open} aria-controls="more-sheet" onClick={() => setOpen(o => !o)}>
        <Ellipsis size={22} aria-hidden="true" />
        <span>More</span>
      </button>
      {open && (
        <div id="more-sheet" className="more-sheet">
          {more.map(([id, label, href, Glyph]) => (
            <a key={id} href={href} className={`more-item ${page === id ? 'on' : ''}`} aria-current={page === id ? 'page' : undefined} onClick={() => setOpen(false)}>
              <Glyph size={20} aria-hidden="true" />{label}
            </a>
          ))}
        </div>
      )}
    </nav>
  )
}

// enquiries: show the Enquiries tab (the enquiry team only, useEnquiriesBadge.js)
export default function Header({ user, search = true, page = 'home', enquiries = false }) {
  const [layout, saveLayout, resetLayout] = useToolbarLayout(user?.uid)
  const [draft, setDraft] = useState(null)   // the toolbar being edited, shown live; null when not editing
  const [busy, setBusy] = useState(false)
  const [toast, say] = useToast()
  const shown = draft || layout
  const editing = draft !== null

  useEffect(() => {
    if (!editing) return undefined
    const esc = e => { if (e.key === 'Escape' && !e.defaultPrevented) setDraft(null) }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [editing])

  async function finish(fn, arg, ok) {
    setBusy(true)
    const msg = await fn(arg)
    setBusy(false); setDraft(null)
    say(msg || ok)
  }

  return (
    <>
    <header className="header">
      <div className="header-row">
        <a className="brand" href="/#/" aria-label="Internal Hub home">
          {/* The website's animated logo: the purple, green and orange sections take turns lighting up
              (layers and timing as on the website; see "Header logo" in hub.css). */}
          <span className="wide-only logo-stack" aria-hidden="true">
            <img className="logo-base" src="/brand/logo-static.png" alt="" width="400" height="190" />
            <img className="logo-fill logo-fill-0" src="/brand/logo-fill-purple.png" alt="" width="400" height="190" />
            <img className="logo-fill logo-fill-1" src="/brand/logo-fill-green.png" alt="" width="400" height="190" />
            <img className="logo-fill logo-fill-2" src="/brand/logo-fill-orange.png" alt="" width="400" height="190" />
            <img className="logo-outline" src="/brand/logo-outline.png" alt="" width="400" height="190" />
          </span>
          <span className="brand-divider wide-only" />
          <img className="narrow-only" src="/brand/logo-mark.png" alt="" width="32" height="32" />
          <span className="brand-name">Internal Hub</span>
        </a>
        <NavTabs items={shown.items} page={page} enquiries={enquiries} />
        <div className="spacer" />
        {search && shown.search !== 'icon' && <div className="wide-only header-search"><SearchButton /></div>}
        {search && (
          <button type="button" className={`icon-btn header-search-icon ${shown.search === 'icon' ? '' : 'narrow-only'}`} onClick={() => openSearch()} aria-label="Search (Ctrl K)" title="Search (Ctrl K)">
            <Icon name="search" size={20} />
          </button>
        )}
        {/* Settings: everyone's own (appearance, notifications), and for
            admins the admin pages behind the admin password. On a phone
            both are under More (light or dark in Settings, Appearance). */}
        <ThemeButton />
        <a className={`icon-btn header-admin wide-only ${page === 'settings' ? 'on' : ''}`} href="/settings/" aria-label="Settings" title="Settings"
          aria-current={page === 'settings' ? 'page' : undefined}>
          <Icon name="settings" size={20} />
        </a>
        {/* Edit your own toolbar (ToolbarEditor.jsx): what changes is only ever shown to you. */}
        <button type="button" className={`icon-btn header-admin wide-only ${editing ? 'on' : ''}`} aria-label="Edit toolbar" title="Edit toolbar" aria-pressed={editing}
          onClick={() => setDraft(editing ? null : clean(layout))}>
          <Pencil size={20} aria-hidden="true" />
        </button>
        <Account user={user} compact={shown.account === 'icon'} />
      </div>
      <div className="stripe-rule" aria-hidden="true"><span /><span /><span /></div>
      {editing && (
        <div className="wide-only">
          <ToolbarEditor draft={draft} onChange={setDraft} enquiries={enquiries} busy={busy}
            onDone={() => finish(saveLayout, draft, 'Toolbar saved.')} onCancel={() => setDraft(null)}
            onReset={() => finish(resetLayout, undefined, 'Toolbar put back to the standard one.')} />
        </div>
      )}
    </header>
    {/* Phones: the sections as bottom tabs, like the staff schedule's, instead of crowding the header. */}
    <BottomNav page={page} enquiries={enquiries} />
    <Toast text={toast} />
    </>
  )
}
