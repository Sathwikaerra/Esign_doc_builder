import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FileSignature } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import useSessionTimeout from '../hooks/useSessionTimeout'
import { listDownloads } from '../services/downloadService'
import { downloadJson, formatDateTime } from '../utils/format'
import Icon from './ui/Icon'
import { Drawer } from './ui/Overlay'
import { CopyButton, EmptyState, Field } from './ui/Controls'
import { useToast } from './ui/Toast'
import './Header.css'

const SESSION_SECONDS = 25 * 60

export default function Header({ onToggleSidebar }) {
  const { user, logout, switchOrganisation, createOrganisation } = useAuth()
  const org = user?.organisation ?? { id: '', name: 'My Organisation' }
  const organisations = user?.organisations?.length ? user.organisations : [{ ...org, role: user?.role }]
  const [switching, setSwitching] = useState(null) // id of the organisation being opened
  const [newOrgName, setNewOrgName] = useState(null) // null = form closed
  const navigate = useNavigate()
  const toast = useToast()
  const [panel, setPanel] = useState(null) // 'org' | 'downloads' | 'user'
  const [downloads, setDownloads] = useState([])
  const userRef = useRef(null)

  // The account menu closes on any click outside it.
  useEffect(() => {
    if (panel !== 'user') return
    const close = (e) => !userRef.current?.contains(e.target) && setPanel(null)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [panel])

  const remaining = useSessionTimeout(SESSION_SECONDS, () => {
    logout()
    navigate('/login', { replace: true, state: { timedOut: true } })
  })
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0')
  const ss = String(remaining % 60).padStart(2, '0')

  const initials = (user?.name || user?.email || '?')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  const openDownloads = () => {
    setDownloads(listDownloads())
    setPanel('downloads')
  }

  const openOrganisation = async (id) => {
    if (id === org.id || switching) return
    setSwitching(id)
    try {
      await switchOrganisation(id) // reloads the app in that organisation
    } catch (err) {
      toast(err.message, 'error')
      setSwitching(null)
    }
  }

  const submitNewOrg = async (e) => {
    e.preventDefault()
    if (!newOrgName?.trim() || switching) return
    setSwitching('new')
    try {
      await createOrganisation(newOrgName)
    } catch (err) {
      toast(err.message, 'error')
      setSwitching(null)
    }
  }

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <header className="app-header">
      <div className="header-left">
        <button className="icon-btn menu-toggle" onClick={onToggleSidebar} aria-label="Toggle menu">
          <Icon name="menu" />
        </button>
        <div className="header-brand" aria-label="Esign Builder">
          <span className="header-brand-mark" aria-hidden="true">
            <FileSignature size={17} strokeWidth={2} />
          </span>
          <span>Esign</span> <strong>Builder</strong>
        </div>
      </div>

      <div className="header-right">
        <button className="org-btn" onClick={() => setPanel('org')}>
          {org.name}
          <Icon name="chevronDown" size={16} />
        </button>

        {/* <div className={`session-timer ${remaining < 120 ? 'warn' : ''}`} title="Session ends after inactivity">
          <Icon name="clock" size={16} />
          <div>
            <strong>
              {mm}:{ss}
            </strong>
            <span>until timeout</span>
          </div>
        </div> */}

        <button className="icon-btn" onClick={openDownloads} aria-label="Downloads" title="Downloads">
          <Icon name="download" />
        </button>

        <div className="user-wrap" ref={userRef}>
          <button className="avatar" onClick={() => setPanel(panel === 'user' ? null : 'user')} aria-label="Account">
            {initials}
          </button>
          {panel === 'user' && (
            <div className="user-menu">
              <div className="user-menu-info">
                <strong>{user?.name}</strong>
                <span className="muted small">{user?.email}</span>
              </div>
              <button onClick={handleLogout}>
                <Icon name="logout" size={16} /> Log out
              </button>
            </div>
          )}
        </div>
      </div>

      <Drawer
        open={panel === 'org'}
        onClose={() => setPanel(null)}
        title="Organisations"
        actions={
          <button
            className="link-btn"
            onClick={() => {
              setPanel(null)
              navigate('/organisation')
            }}
          >
            Manage
          </button>
        }
      >
        <p className="drawer-section">Your organisations</p>
        {organisations.map((o) => {
          const active = o.id === org.id
          return (
            // A div, not a button: the active row holds a Copy button, and buttons cannot nest
            <div
              key={o.id}
              role="button"
              tabIndex={active ? -1 : 0}
              aria-disabled={!!switching || active}
              className={`org-item org-switch ${active ? 'active' : ''} ${switching ? 'busy' : ''}`}
              onClick={() => openOrganisation(o.id)}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openOrganisation(o.id))}
              title={active ? 'You are working in this organisation' : `Switch to ${o.name}`}
            >
              <Icon name="building" />
              <div>
                <strong>{o.name}</strong>
                <span className="muted small">
                  {o.role === 'admin' ? 'Admin' : 'Member'}
                  {active && (
                    <>
                      {' · '}ID: {o.id.slice(0, 8)}…
                      <CopyButton text={o.id} onCopied={() => toast('Organisation ID copied')} />
                    </>
                  )}
                </span>
              </div>
              {active ? (
                <Icon name="checkCircle" className="org-check" />
              ) : switching === o.id ? (
                <span className="muted small">Opening…</span>
              ) : null}
            </div>
          )
        })}

        <div className="org-new">
          {newOrgName === null ? (
            <button type="button" className="btn soft sm" onClick={() => setNewOrgName('')} disabled={!!switching}>
              <Icon name="plus" size={14} /> Create organisation
            </button>
          ) : (
            <form onSubmit={submitNewOrg} className="org-new-form">
              <Field
                label="Organisation name"
                autoFocus
                maxLength={200}
                value={newOrgName}
                onChange={(e) => setNewOrgName(e.target.value)}
                disabled={!!switching}
              />
              <div className="org-new-actions">
                <button type="button" className="btn sm" onClick={() => setNewOrgName(null)} disabled={!!switching}>
                  Cancel
                </button>
                <button className="btn primary sm" disabled={!newOrgName.trim() || !!switching}>
                  {switching === 'new' ? 'Creating…' : 'Create'}
                </button>
              </div>
              <span className="muted small">You will be its admin, and it opens straight away.</span>
            </form>
          )}
        </div>
      </Drawer>

      <Drawer
        open={panel === 'downloads'}
        onClose={() => setPanel(null)}
        title="Downloads"
        subtitle="Export files are available for 24 hours from completion."
        actions={
          <button className="icon-btn" onClick={() => setDownloads(listDownloads())} aria-label="Refresh">
            <Icon name="refresh" size={16} />
          </button>
        }
        width={420}
      >
        {downloads.length === 0 ? (
          <EmptyState title="No downloads yet" message="Workflow exports will show up here." />
        ) : (
          downloads.map((d) => (
            <div key={d.id} className="download-item">
              <Icon name="file" />
              <div>
                <strong>{d.filename}</strong>
                <span className="muted small">{formatDateTime(d.createdAt)}</span>
              </div>
              <button className="icon-btn" onClick={() => downloadJson(d.filename, d.data)} aria-label="Download again">
                <Icon name="download" size={16} />
              </button>
            </div>
          ))
        )}
      </Drawer>
    </header>
  )
}
