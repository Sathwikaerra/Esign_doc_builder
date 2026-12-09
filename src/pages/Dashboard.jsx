import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { listContracts } from '../services/contractService'
import { CONTRACT_STATUS } from '../constants/contracts'
import { SIGNATURE_METHODS } from '../constants/workflow'
import { formatDateTime } from '../utils/format'
import { useAuth } from '../context/AuthContext'
import Icon from '../components/ui/Icon'
import { EmptyState, SortTh } from '../components/ui/Controls'
import AnimatedNumber from '../components/ui/AnimatedNumber'
import MethodIcon from '../components/signing/MethodIcon'
import { useToast } from '../components/ui/Toast'
import './Dashboard.css'

const RANGES = [
  { id: 'today', label: 'Today', previous: 'yesterday' },
  { id: 'yesterday', label: 'Yesterday', previous: 'the day before' },
  { id: 'last7', label: 'Last 7 days', previous: 'previous 7 days' },
  { id: 'custom', label: 'Custom', previous: 'previous period' },
]

const DAY = 24 * 60 * 60 * 1000
const CONTRACT_PAGE_SIZES = [5, 10, 25, 50]
const STATUS_ORDER = ['incomplete', 'completed', 'declined', 'expired', 'cancelled']
const TABS = ['incomplete', 'completed', 'declined', 'expired', 'cancelled', 'all']

// Status colours, shared by the activity chart, the breakdown and the contracts table
const STATUS_COLORS = { incomplete: '#f59e0b', completed: '#16a34a', declined: '#e11d48', expired: '#94a3b8', cancelled: '#64748b' }

const SORTERS = {
  name: (a, b) => a.name.localeCompare(b.name),
  createdAt: (a, b) => new Date(a.createdAt) - new Date(b.createdAt),
  expiresAt: (a, b) => new Date(a.expiresAt) - new Date(b.expiresAt),
}

function rangeBounds(range, custom) {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const end = new Date()
  end.setHours(23, 59, 59, 999)
  if (range === 'yesterday') {
    start.setDate(start.getDate() - 1)
    end.setDate(end.getDate() - 1)
  } else if (range === 'last7') {
    start.setDate(start.getDate() - 6)
  } else if (range === 'custom' && custom.from && custom.to) {
    return [new Date(`${custom.from}T00:00:00`), new Date(`${custom.to}T23:59:59.999`)]
  }
  return [start, end]
}

// Contracts list reviewers with the signers; these numbers are about signing
const signersOf = (c) => c.signers.filter((s) => s.kind !== 'reviewer')
const inReview = (c) => c.signers.some((s) => s.kind === 'reviewer' && !s.signed)
const createdWithin = (c, [from, to]) => {
  const t = new Date(c.createdAt)
  return t >= from && t <= to
}

function greeting() {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// "in 3 days", "in 5 hours", "2 days ago"
function relative(date) {
  const diff = new Date(date) - Date.now()
  const abs = Math.abs(diff)
  const [n, unit] = abs >= DAY ? [Math.round(abs / DAY), 'day'] : [Math.max(1, Math.round(abs / 3600000)), 'hour']
  const text = `${n} ${unit}${n === 1 ? '' : 's'}`
  return diff >= 0 ? `in ${text}` : `${text} ago`
}

// 5 h, 1.5 days
function duration(ms) {
  if (!Number.isFinite(ms)) return '–'
  const hours = ms / 3600000
  if (hours < 1) return `${Math.max(1, Math.round(ms / 60000))} min`
  if (hours < 24) return `${Math.round(hours)} h`
  const days = hours / 24
  return `${days < 10 ? days.toFixed(1).replace(/\.0$/, '') : Math.round(days)} days`
}

function matchesContractSearch(contract, searchTerm) {
  if (!searchTerm) return true
  const signers = signersOf(contract)
  const signed = signers.filter((signer) => signer.signed).length
  const reviewing = contract.status === 'incomplete' && inReview(contract)
  const status = CONTRACT_STATUS[contract.status]?.label ?? contract.status
  const expiresOrCompleted =
    contract.status === 'incomplete'
      ? `Expires ${relative(contract.expiresAt)}`
      : formatDateTime(contract.completedAt || contract.expiresAt)
  const values = [
    contract.name,
    contract.id,
    ...contract.signers.map((signer) => `${signer.name} ${signer.kind === 'reviewer' ? 'reviewer' : 'signer'}`),
    reviewing ? 'Waiting on review In review' : '',
    `${signed}/${signers.length} signed`,
    formatDateTime(contract.createdAt),
    expiresOrCompleted,
    contract.estamping,
    status,
  ]
  return values.some((value) => String(value ?? '').toLowerCase().includes(searchTerm))
}

const initials = (name) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

/*
 * Columns for the activity chart: one per day of the range (at least the 7 days ending on its last day),
 * grouped into at most 31 columns for long custom ranges. Each column counts contracts by status.
 */
function activityColumns(contracts, [from, to]) {
  const last = new Date(to)
  last.setHours(0, 0, 0, 0)
  const days = Math.max(7, Math.round((to - from) / DAY))
  const perColumn = Math.ceil(days / 31)
  const columns = Math.ceil(days / perColumn)
  const first = new Date(last)
  first.setDate(first.getDate() - (columns * perColumn - 1))
  const out = Array.from({ length: columns }, (_, i) => {
    const start = new Date(first)
    start.setDate(start.getDate() + i * perColumn)
    return { start, counts: Object.fromEntries(STATUS_ORDER.map((s) => [s, 0])), total: 0 }
  })
  for (const c of contracts) {
    const i = Math.floor((new Date(c.createdAt) - first) / (DAY * perColumn))
    if (i < 0 || i >= columns) continue
    out[i].counts[c.status] = (out[i].counts[c.status] ?? 0) + 1
    out[i].total += 1
  }
  return { columns: out, perColumn }
}

export default function Dashboard() {
  const toast = useToast()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [contracts, setContracts] = useState(null)
  const [range, setRange] = useState('last7')
  const [custom, setCustom] = useState({ from: '', to: '' })
  const [showCustom, setShowCustom] = useState(false)
  const [sort, setSort] = useState({ key: 'createdAt', dir: -1 })
  const [statusFilter, setStatusFilter] = useState('incomplete')
  const [contractPage, setContractPage] = useState(0)
  const [contractsPerPage, setContractsPerPage] = useState(10)
  const [contractSearch, setContractSearch] = useState('')

  useEffect(() => {
    listContracts()
      .then(setContracts)
      .catch((err) => {
        setContracts([])
        toast(err.message, 'error')
      })
  }, [])

  const bounds = useMemo(() => rangeBounds(range, custom), [range, custom])
  // The period of the same length just before the selected one, for the "vs previous" figures
  const previousBounds = useMemo(() => {
    const span = bounds[1] - bounds[0]
    return [new Date(bounds[0] - span - 1), new Date(bounds[0] - 1)]
  }, [bounds])
  const inRange = useMemo(() => (contracts ?? []).filter((c) => createdWithin(c, bounds)), [contracts, bounds])
  const inPrevious = useMemo(() => (contracts ?? []).filter((c) => createdWithin(c, previousBounds)), [contracts, previousBounds])

  const countIn = (list, status) => list.filter((c) => c.status === status).length
  const count = (status) => countIn(inRange, status)
  const rate = (list) => (list.length ? Math.round((countIn(list, 'completed') / list.length) * 100) : 0)
  const avgCompletion = (list) => {
    const done = list.filter((c) => c.status === 'completed' && c.completedAt)
    return done.length ? done.reduce((sum, c) => sum + (new Date(c.completedAt) - new Date(c.createdAt)), 0) / done.length : NaN
  }

  // Reviewers' approvals are not signatures
  const signatures = inRange.flatMap((c) => c.signers.filter((s) => s.signed && s.kind !== 'reviewer'))
  const searchTerm = contractSearch.trim().toLowerCase()
  const listed = inRange
    .filter((c) => statusFilter === 'all' || c.status === statusFilter)
    .filter((c) => matchesContractSearch(c, searchTerm))
    .sort((a, b) => SORTERS[sort.key](a, b) * sort.dir)
  const pageCount = Math.ceil(listed.length / contractsPerPage)
  const pageStart = contractPage * contractsPerPage
  const visibleContracts = listed.slice(pageStart, pageStart + contractsPerPage)
  const firstVisibleContract = listed.length ? pageStart + 1 : 0
  const lastVisibleContract = Math.min(pageStart + contractsPerPage, listed.length)
  const toggleSort = (key) => setSort((s) => ({ key, dir: s.key === key ? -s.dir : 1 }))

  useEffect(() => {
    setContractPage(0)
  }, [statusFilter, range, custom.from, custom.to, contractSearch, contractsPerPage])

  useEffect(() => {
    if (pageCount > 0 && contractPage >= pageCount) setContractPage(pageCount - 1)
  }, [contractPage, pageCount])

  // What needs attention right now, across all contracts (not just the selected range)
  const open = (contracts ?? []).filter((c) => c.status === 'incomplete')
  const expiring = open.filter((c) => new Date(c.expiresAt) - Date.now() < 3 * DAY).sort((a, b) => new Date(a.expiresAt) - new Date(b.expiresAt))
  const reviewing = open.filter(inReview)
  const declined = inRange.filter((c) => c.status === 'declined')
  const attention = [
    { id: 'expiring', label: 'Expiring within 3 days', icon: 'clock', tone: 'red', items: expiring, note: (c) => `Expires ${relative(c.expiresAt)}` },
    { id: 'review', label: 'Waiting on reviewers', icon: 'eye', tone: 'amber', items: reviewing, note: (c) => `Sent ${relative(c.createdAt)}` },
    { id: 'declined', label: 'Declined', icon: 'xCircle', tone: 'rose', items: declined, note: (c) => `Created ${relative(c.createdAt)}` },
  ].filter((a) => a.items.length)

  const rangeInfo = RANGES.find((r) => r.id === range)
  const kpis = [
    { label: 'Sent', value: inRange.length, previous: inPrevious.length, icon: 'send' },
    { label: 'In progress', value: count('incomplete'), previous: countIn(inPrevious, 'incomplete'), icon: 'hourglass', neutral: true },
    { label: 'Completed', value: count('completed'), previous: countIn(inPrevious, 'completed'), icon: 'checkCircle' },
    { label: 'Completion rate', value: rate(inRange), previous: rate(inPrevious), suffix: '%', icon: 'shield', ring: true },
    {
      label: 'Avg. time to complete',
      text: duration(avgCompletion(inRange)),
      icon: 'clock',
      hint: `${count('completed')} completed contract${count('completed') === 1 ? '' : 's'}`,
    },
  ]

  const activity = useMemo(() => activityColumns(contracts ?? [], bounds), [contracts, bounds])
  // Rounded up to an even number so the middle gridline sits on a whole number
  const activityMax = Math.max(2, Math.ceil(Math.max(...activity.columns.map((c) => c.total)) / 2) * 2)
  const statusRows = STATUS_ORDER.map((s) => ({ id: s, label: CONTRACT_STATUS[s].label, value: count(s), color: STATUS_COLORS[s] }))
  const methodRows = SIGNATURE_METHODS.map((m) => ({ ...m, value: signatures.filter((s) => s.method === m.id).length })).sort((a, b) => b.value - a.value)
  const methodMax = Math.max(1, ...methodRows.map((m) => m.value))

  const pickRange = (id) => {
    if (id === 'custom') setShowCustom((s) => !s)
    else {
      setRange(id)
      setShowCustom(false)
    }
  }

  const summary = contracts
    ? open.length
      ? [
          `${open.length} contract${open.length === 1 ? '' : 's'} in progress`,
          reviewing.length && `${reviewing.length} waiting on reviewers`,
          expiring.length && `${expiring.length} expiring within 3 days`,
        ]
          .filter(Boolean)
          .join(' · ')
      : 'Everything is signed. Nothing is waiting on anyone right now.'
    : 'Loading your contracts…'

  return (
    <div className="page db">
      <div className="db-top">
        {/* ---------- Header ---------- */}
        <header className="db-head">
          <div className="db-head-text">
            <p className="db-date">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
            <h1>
              {greeting()}, {user?.name?.split(' ')[0] || 'there'}
            </h1>
            <p className="db-summary">{summary}</p>
          </div>
          <div className="db-head-actions">
            <div className="db-range" role="group" aria-label="Date range">
              {RANGES.map((r) => (
                <button key={r.id} className={range === r.id ? 'on' : ''} onClick={() => pickRange(r.id)} aria-pressed={range === r.id}>
                  {r.id === 'custom' && range === 'custom' && custom.from ? `${custom.from} → ${custom.to}` : r.label}
                </button>
              ))}
              {showCustom && (
                <div className="range-popover">
                  <label>
                    From
                    <input type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} />
                  </label>
                  <label>
                    To
                    <input type="date" value={custom.to} min={custom.from} onChange={(e) => setCustom({ ...custom, to: e.target.value })} />
                  </label>
                  <button
                    className="btn primary sm"
                    disabled={!custom.from || !custom.to}
                    onClick={() => {
                      setRange('custom')
                      setShowCustom(false)
                    }}
                  >
                    Apply
                  </button>
                </div>
              )}
            </div>
            <Link to="/templates" className="btn db-btn-quiet">
              <Icon name="template" size={16} /> Templates
            </Link>
            <Link to="/workflows" className="btn primary">
              <Icon name="send" size={16} /> Start a contract
            </Link>
          </div>
        </header>

        {/* ---------- Key figures ---------- */}
        <section className="db-kpis" aria-label="Key figures">
          {kpis.map((k) => {
            const delta = k.previous === undefined ? null : k.value - k.previous
            return (
              <div key={k.label} className="db-kpi">
                <span className="db-kpi-label">
                  <Icon name={k.icon} size={15} /> {k.label}
                </span>
                <div className="db-kpi-value">
                  {k.ring && <Ring value={contracts ? k.value : 0} />}
                  <strong>{!contracts ? '–' : k.text ?? <AnimatedNumber value={k.value} />}</strong>
                  {k.suffix && contracts && <span className="db-kpi-suffix">{k.suffix}</span>}
                </div>
                {delta !== null ? (
                  <span className={`db-delta ${k.neutral || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down'}`} title={`vs ${rangeInfo?.previous}`}>
                    {delta === 0 ? 'No change' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)}${k.suffix ?? ''}`}
                    <span className="db-delta-vs"> vs {rangeInfo?.previous}</span>
                  </span>
                ) : (
                  <span className="db-delta flat">{k.hint}</span>
                )}
              </div>
            )
          })}
        </section>

      </div>

      {/* ---------- Needs attention ---------- */}
      {attention.length > 0 && (
        <section className="db-attention" aria-label="Needs attention">
          {attention.map((a) => (
            <div key={a.id} className={`db-alert ${a.tone}`}>
              <div className="db-alert-head">
                <span className="db-alert-icon">
                  <Icon name={a.icon} size={16} />
                </span>
                <strong>{a.label}</strong>
                <span className="db-alert-count">{a.items.length}</span>
              </div>
              <ul>
                {a.items.slice(0, 3).map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => navigate(`/contracts/${c.id}`)}>
                      <span className="db-alert-name">{c.name}</span>
                      <span className="db-alert-note">{a.note(c)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {a.items.length > 3 && <span className="db-alert-more">+{a.items.length - 3} more</span>}
            </div>
          ))}
        </section>
      )}

      {/* ---------- Charts ---------- */}
      <section className="db-grid">
        <div className="db-card db-activity">
          <div className="db-card-head">
            <div>
              <h3>Activity</h3>
              <p className="muted small">Contracts sent {activity.perColumn > 1 ? `per ${activity.perColumn} days` : 'per day'}, by current status</p>
            </div>
            <ul className="db-key">
              {statusRows
                .filter((s) => s.value || s.id === 'incomplete' || s.id === 'completed')
                .map((s) => (
                  <li key={s.id}>
                    <span className="db-dot" style={{ background: s.color }} /> {s.label}
                  </li>
                ))}
            </ul>
          </div>
          <div className="db-chart" role="img" aria-label="Contracts sent per day">
            <div className="db-chart-grid" aria-hidden="true">
              {[activityMax, activityMax / 2, 0].map((v, i) => (
                <span key={i}>{v}</span>
              ))}
            </div>
            <div className="db-chart-cols">
              {activity.columns.map((col) => {
                const day = col.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
                const tip = `${day}: ${col.total} sent${STATUS_ORDER.filter((s) => col.counts[s])
                  .map((s) => `\n${CONTRACT_STATUS[s].label}: ${col.counts[s]}`)
                  .join('')}`
                return (
                  <div key={col.start.toISOString()} className="db-col" title={tip}>
                    <div className="db-col-bar" style={{ height: `${(col.total / activityMax) * 100}%` }}>
                      {STATUS_ORDER.filter((s) => col.counts[s]).map((s) => (
                        <span key={s} style={{ flexGrow: col.counts[s], background: STATUS_COLORS[s] }} />
                      ))}
                    </div>
                    <span className="db-col-label">
                      {activity.columns.length <= 10 && <b>{col.start.toLocaleDateString('en-GB', { weekday: 'short' })}</b>}
                      {col.start.getDate()}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </div>

        <div className="db-card db-side">
          <div className="db-card-head">
            <h3>Status</h3>
            <span className="muted small">{inRange.length} sent</span>
          </div>
          <div className="db-stack" aria-hidden="true">
            {inRange.length ? (
              statusRows.filter((s) => s.value).map((s) => <span key={s.id} style={{ flexGrow: s.value, background: s.color }} />)
            ) : (
              <span className="empty" />
            )}
          </div>
          <ul className="db-status">
            {statusRows.map((s) => (
              <li key={s.id}>
                <button type="button" className={statusFilter === s.id ? 'on' : ''} onClick={() => setStatusFilter(s.id)} aria-pressed={statusFilter === s.id}>
                  <span className="db-dot" style={{ background: s.color }} />
                  {s.label}
                  <span className="db-status-pct">{inRange.length ? Math.round((s.value / inRange.length) * 100) : 0}%</span>
                  <strong>{s.value}</strong>
                </button>
              </li>
            ))}
          </ul>

        </div>

        <div className="db-card db-side">
          <div className="db-card-head">
            <h3>Signing methods</h3>
            <span className="muted small">{contracts ? signatures.length : '–'} signatures</span>
          </div>
          <ul className="db-methods">
            {methodRows.map((m) => (
              <li key={m.id} className={m.value ? '' : 'zero'}>
                <MethodIcon method={m.id} size={22} />
                <span className="db-method-name">{m.label}</span>
                <span className="db-method-bar">
                  <span style={{ width: `${(m.value / methodMax) * 100}%` }} />
                </span>
                <strong>{m.value}</strong>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------- Contracts ---------- */}
      <section className="db-card db-contracts">
        <div className="db-contracts-head">
          <h3>Contracts</h3>
          <p className="muted small">Sent in the selected period: {rangeInfo?.label.toLowerCase()}</p>
        </div>
        <div className="db-toolbar">
          <div className="db-tabs" role="tablist" aria-label="Filter by status">
            {TABS.map((s) => (
              <button
                key={s}
                role="tab"
                aria-selected={statusFilter === s}
                className={statusFilter === s ? 'on' : ''}
                style={{ '--tc': STATUS_COLORS[s] ?? 'var(--primary)' }}
                onClick={() => setStatusFilter(s)}
              >
                <span className="db-tab-dot" />
                {s === 'all' ? 'All' : CONTRACT_STATUS[s].label}
                <span className="db-tab-count">{s === 'all' ? inRange.length : count(s)}</span>
              </button>
            ))}
          </div>
          <label className="db-search">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={contractSearch}
              onChange={(event) => setContractSearch(event.target.value)}
              placeholder="Search contracts, people, status…"
              aria-label="Search all contract columns"
            />
          </label>
        </div>

        <div className="table-wrap db-table">
          <table>
            <thead>
              <tr>
                <th className="db-serial">S.No</th>
                <SortTh label="Contract" k="name" sort={sort} onSort={toggleSort} />
                <th>People</th>
                <th>Progress</th>
                <SortTh label="Created" k="createdAt" sort={sort} onSort={toggleSort} />
                <SortTh label="Expires / completed" k="expiresAt" sort={sort} onSort={toggleSort} />
                <th>eStamping</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {!contracts &&
                [1, 2, 3].map((i) => (
                  <tr key={i} className="skeleton-row">
                    {Array.from({ length: 8 }, (_, j) => (
                      <td key={j}>
                        <span className="skeleton" />
                      </td>
                    ))}
                  </tr>
                ))}
              {visibleContracts.map((c, index) => (
                <ContractRow key={c.id} c={c} serialNumber={pageStart + index + 1} onOpen={() => navigate(`/contracts/${c.id}`)} />
              ))}
            </tbody>
          </table>
        </div>
        {contracts && listed.length > 0 && (
          <div className="db-pagination">
            <label className="db-page-size">
              Rows per page:
              <select value={contractsPerPage} onChange={(event) => setContractsPerPage(Number(event.target.value))} aria-label="Rows per page">
                {CONTRACT_PAGE_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <span className="db-page-range">
              {firstVisibleContract}–{lastVisibleContract} of {listed.length}
            </span>
            <button type="button" className="db-page-btn" disabled={contractPage === 0} onClick={() => setContractPage((page) => page - 1)} aria-label="Previous contracts page">
              <Icon name="chevronLeft" size={18} />
            </button>
            <button
              type="button"
              className="db-page-btn"
              disabled={contractPage >= pageCount - 1}
              onClick={() => setContractPage((page) => page + 1)}
              aria-label="Next contracts page"
            >
              <Icon name="chevronRight" size={18} />
            </button>
          </div>
        )}
        {contracts && listed.length === 0 && (
          <EmptyState
            title={statusFilter === 'all' ? 'No contracts' : `No ${CONTRACT_STATUS[statusFilter].label.toLowerCase()} contracts`}
            message={searchTerm ? 'Nothing matches your search in this period.' : 'Contracts sent in the selected period appear here. Start one from the Workflows page.'}
          />
        )}
      </section>
    </div>
  )
}

function ContractRow({ c, serialNumber, onOpen }) {
  const st = CONTRACT_STATUS[c.status] ?? { label: c.status, tone: 'grey' }
  const signers = signersOf(c)
  const signed = signers.filter((s) => s.signed).length
  const reviewing = c.status === 'incomplete' && inReview(c)
  const pct = c.status === 'completed' ? 100 : signers.length ? Math.round((signed / signers.length) * 100) : 0
  const urgent = c.status === 'incomplete' && new Date(c.expiresAt) - Date.now() < 3 * DAY
  return (
    <tr className="row-link" style={{ '--c': STATUS_COLORS[c.status] ?? '#94a3b8' }} onClick={onOpen}>
      <td className="db-serial">{serialNumber}</td>
      <td>
        <div className="db-cell-name">
          <strong>{c.name}</strong>
          <span className="muted small">{c.id.slice(0, 10)}…</span>
        </div>
      </td>
      <td>
        <div className="db-people" title={c.signers.map((s) => `${s.name}${s.kind === 'reviewer' ? ' (reviewer)' : ''}${s.signed ? ' ✓' : ''}`).join(', ')}>
          {c.signers.slice(0, 4).map((s) => (
            <span key={s.order} className={`db-avatar ${s.signed ? 'done' : ''} ${s.kind === 'reviewer' ? 'rev' : ''}`}>
              {initials(s.name)}
            </span>
          ))}
          {c.signers.length > 4 && <span className="db-avatar more">+{c.signers.length - 4}</span>}
        </div>
      </td>
      <td>
        <div className="db-progress">
          <span className="db-progress-track">
            <span style={{ width: `${pct}%` }} />
          </span>
          <span className="muted small">{reviewing ? 'Waiting on review' : `${signed}/${signers.length} signed`}</span>
        </div>
      </td>
      <td className="nowrap">{formatDateTime(c.createdAt)}</td>
      <td className="nowrap">
        {c.status === 'incomplete' ? (
          <span className={`db-expires ${urgent ? 'urgent' : ''}`}>
            {urgent && <Icon name="clock" size={13} />} Expires {relative(c.expiresAt)}
          </span>
        ) : c.completedAt ? (
          formatDateTime(c.completedAt)
        ) : (
          <span className="muted">{formatDateTime(c.expiresAt)}</span>
        )}
      </td>
      <td>{c.estamping}</td>
      <td>
        <span className="db-pill">{reviewing ? 'In review' : st.label}</span>
      </td>
    </tr>
  )
}

// Small progress ring for the completion rate
function Ring({ value }) {
  return (
    <svg className="db-ring" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="15" className="db-ring-track" />
      <circle cx="18" cy="18" r="15" className="db-ring-fill" pathLength="100" strokeDasharray={`${value} 100`} />
    </svg>
  )
}
