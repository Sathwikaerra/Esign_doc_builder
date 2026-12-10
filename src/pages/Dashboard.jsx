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
  const activity = useMemo(() => activityColumns(contracts ?? [], bounds), [contracts, bounds])
  const series = (pick) => activity.columns.map(pick)
  const kpis = [
    { label: 'Contracts sent', value: inRange.length, previous: inPrevious.length, icon: 'send', color: '#2563eb', trend: series((c) => c.total) },
    {
      label: 'In progress',
      value: count('incomplete'),
      previous: countIn(inPrevious, 'incomplete'),
      icon: 'hourglass',
      color: '#f59e0b',
      neutral: true,
      trend: series((c) => c.counts.incomplete),
    },
    { label: 'Completed', value: count('completed'), previous: countIn(inPrevious, 'completed'), icon: 'checkCircle', color: '#16a34a', trend: series((c) => c.counts.completed) },
    {
      label: 'Completion rate',
      value: rate(inRange),
      previous: rate(inPrevious),
      suffix: '%',
      icon: 'shield',
      color: '#7c3aed',
      ring: true,
      trend: series((c) => (c.total ? c.counts.completed / c.total : 0)),
    },
    {
      label: 'Avg. time to complete',
      text: duration(avgCompletion(inRange)),
      icon: 'clock',
      color: '#0891b2',
      hint: `${count('completed')} completed contract${count('completed') === 1 ? '' : 's'}`,
    },
  ]
  // Rounded up to an even number so the middle gridline sits on a whole number
  const activityMax = Math.max(2, Math.ceil(Math.max(...activity.columns.map((c) => c.total)) / 2) * 2)
  const totalSigned = signatures.length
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
        {/* ---------- Hero ---------- */}
        <header className="db-hero">
          <div className="db-hero-text">
            <span className="db-hero-chip">
              <Icon name="calendar" size={13} /> {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
            </span>
            <h1>
              {greeting()}, <span className="db-hero-name">{user?.name?.split(' ')[0] || 'there'}</span>
            </h1>
            <p className="db-summary">{summary}</p>
            <div className="db-hero-actions">
              <Link to="/workflows" className="btn primary db-hero-cta">
                <Icon name="send" size={16} /> Start a contract
              </Link>
              <Link to="/templates" className="btn db-btn-quiet">
                <Icon name="template" size={16} /> Templates
              </Link>
            </div>
          </div>
          <div className="db-hero-side">
            <div className="db-hero-stat">
              <strong>{contracts ? totalSigned : '–'}</strong>
              <span>signatures collected</span>
            </div>
            <div className="db-hero-stat">
              <strong>{contracts ? `${rate(inRange)}%` : '–'}</strong>
              <span>completion rate</span>
            </div>
            <HeroArt />
          </div>
        </header>

        {/* ---------- Overview: date range + key figures ---------- */}
        <div className="db-overview-head">
          <div>
            <h2>Overview</h2>
            <p className="muted small">{rangeInfo?.id === 'custom' && custom.from ? `${custom.from} to ${custom.to}` : rangeInfo?.label}, compared with {rangeInfo?.previous}</p>
          </div>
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
        </div>

        <section className="db-kpis" aria-label="Key figures">
          {kpis.map((k, i) => {
            const delta = k.previous === undefined ? null : k.value - k.previous
            return (
              <div key={k.label} className="db-kpi" style={{ '--k': k.color, '--i': i }}>
                <div className="db-kpi-top">
                  <span className="db-kpi-icon">
                    <Icon name={k.icon} size={18} />
                  </span>
                  {delta !== null ? (
                    <span className={`db-delta ${k.neutral || delta === 0 ? 'flat' : delta > 0 ? 'up' : 'down'}`} title={`vs ${rangeInfo?.previous}`}>
                      {delta === 0 ? '– 0' : `${delta > 0 ? '▲' : '▼'} ${Math.abs(delta)}${k.suffix ?? ''}`}
                    </span>
                  ) : null}
                </div>
                <span className="db-kpi-label">{k.label}</span>
                <div className="db-kpi-value">
                  <strong>{!contracts ? '–' : k.text ?? <AnimatedNumber value={k.value} />}</strong>
                  {k.suffix && contracts && <span className="db-kpi-suffix">{k.suffix}</span>}
                  {k.ring && <Ring value={contracts ? k.value : 0} />}
                </div>
                {k.trend ? <Sparkline values={k.trend} /> : <span className="db-kpi-hint">{k.hint}</span>}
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
              <h3>Signing activity</h3>
              <p className="muted small">Contracts sent and completed {activity.perColumn > 1 ? `per ${activity.perColumn} days` : 'per day'}</p>
            </div>
            <ul className="db-key">
              <li>
                <span className="db-key-line" style={{ background: '#2563eb' }} /> Sent
              </li>
              <li>
                <span className="db-key-line" style={{ background: '#16a34a' }} /> Completed
              </li>
            </ul>
          </div>
          <ActivityChart columns={activity.columns} max={activityMax} perColumn={activity.perColumn} />
        </div>

        <div className="db-card db-side">
          <div className="db-card-head">
            <div>
              <h3>Contract status</h3>
              <p className="muted small">Click a status to filter the table</p>
            </div>
          </div>
          <div className="db-donut-wrap">
            <Donut rows={statusRows} total={inRange.length} />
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
            <div>
              <h3>Signing methods</h3>
              <p className="muted small">{contracts ? totalSigned : '–'} signatures in this period</p>
            </div>
          </div>
          <ul className="db-methods">
            {methodRows.map((m) => (
              <li key={m.id} className={m.value ? '' : 'zero'}>
                <span className="db-method-icon">
                  <MethodIcon method={m.id} size={20} />
                </span>
                <div className="db-method-body">
                  <div className="db-method-row">
                    <span className="db-method-name">{m.label}</span>
                    <strong>
                      {m.value}
                      <span className="db-method-pct">{totalSigned ? ` · ${Math.round((m.value / totalSigned) * 100)}%` : ''}</span>
                    </strong>
                  </div>
                  <span className="db-method-bar">
                    <span style={{ width: `${(m.value / methodMax) * 100}%` }} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---------- Contracts ---------- */}
      <section className="db-card db-contracts">
        <div className="db-contracts-head">
          <div className="db-contracts-title">
            <h3>Contracts</h3>
            <p className="muted small">Sent in the selected period: {rangeInfo?.label.toLowerCase()}</p>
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
        <div className="db-toolbar">
          <div className="seg-tabs db-tabs" role="tablist" aria-label="Filter by status">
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
                <span className="seg-count">{s === 'all' ? inRange.length : count(s)}</span>
              </button>
            ))}
          </div>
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

// Smooth curve through points (Catmull-Rom converted to cubic Béziers); control points are kept within
// [0, maxY] so the curve never dips below the baseline between points
function smoothPath(points, maxY = Infinity) {
  if (points.length < 2) return ''
  let d = `M${points[0][0]},${points[0][1]}`
  for (let i = 0; i < points.length - 1; i++) {
    const [x0, y0] = points[i - 1] ?? points[i]
    const [x1, y1] = points[i]
    const [x2, y2] = points[i + 1]
    const [x3, y3] = points[i + 2] ?? points[i + 1]
    const clamp = (v) => Math.min(Math.max(v, 0), maxY)
    const c1 = [x1 + (x2 - x0) / 6, clamp(y1 + (y2 - y0) / 6)]
    const c2 = [x2 - (x3 - x1) / 6, clamp(y2 - (y3 - y1) / 6)]
    d += ` C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`
  }
  return d
}

// Small trend line at the bottom of a key-figure card
function Sparkline({ values }) {
  const w = 160
  const h = 40
  const max = Math.max(...values, 0)
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * w, max ? h - 4 - (v / max) * (h - 10) : h - 4])
  const line = smoothPath(pts, h - 4)
  return (
    <svg className="db-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <path d={`${line} L${w},${h} L0,${h} Z`} className="db-spark-area" />
      <path d={line} className="db-spark-line" />
    </svg>
  )
}

// Area chart of contracts sent and completed, with a hover readout per day
function ActivityChart({ columns, max, perColumn }) {
  const [hover, setHover] = useState(null)
  const W = 600
  const H = 220
  const x = (i) => (i / Math.max(1, columns.length - 1)) * W
  const y = (v) => H - (v / max) * H
  const sent = columns.map((c, i) => [x(i), y(c.total)])
  const done = columns.map((c, i) => [x(i), y(c.counts.completed)])
  const sentLine = smoothPath(sent, H)
  const doneLine = smoothPath(done, H)
  const col = hover === null ? null : columns[hover]
  const pct = (i) => (columns.length > 1 ? (i / (columns.length - 1)) * 100 : 50)
  const label = (c) =>
    perColumn > 1 ? c.start.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : c.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })
  return (
    <div className="db-area" role="img" aria-label="Contracts sent and completed per day">
      <div className="db-area-grid" aria-hidden="true">
        {[max, max / 2, 0].map((v, i) => (
          <span key={i}>{v}</span>
        ))}
      </div>
      <div className="db-area-plot" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="db-grad-sent" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2563eb" stopOpacity="0.28" />
              <stop offset="100%" stopColor="#2563eb" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="db-grad-done" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#16a34a" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#16a34a" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={`${sentLine} L${W},${H} L0,${H} Z`} fill="url(#db-grad-sent)" />
          <path d={`${doneLine} L${W},${H} L0,${H} Z`} fill="url(#db-grad-done)" />
          <path d={sentLine} className="db-area-line sent" />
          <path d={doneLine} className="db-area-line done" />
        </svg>
        {col && (
          <>
            <span className="db-area-cursor" style={{ left: `${pct(hover)}%` }} />
            <span className="db-area-dot sent" style={{ left: `${pct(hover)}%`, top: `${(1 - col.total / max) * 100}%` }} />
            <span className="db-area-dot done" style={{ left: `${pct(hover)}%`, top: `${(1 - col.counts.completed / max) * 100}%` }} />
            <div className={`db-area-tip ${pct(hover) > 70 ? 'left' : ''}`} style={{ left: `${pct(hover)}%` }}>
              <strong>{col.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</strong>
              <span>
                <i style={{ background: '#2563eb' }} /> Sent <b>{col.total}</b>
              </span>
              <span>
                <i style={{ background: '#16a34a' }} /> Completed <b>{col.counts.completed}</b>
              </span>
              {col.counts.incomplete > 0 && (
                <span>
                  <i style={{ background: '#f59e0b' }} /> In progress <b>{col.counts.incomplete}</b>
                </span>
              )}
            </div>
          </>
        )}
        <div className="db-area-hits">
          {columns.map((c, i) => (
            <span key={c.start.toISOString()} onMouseEnter={() => setHover(i)} />
          ))}
        </div>
      </div>
      <div className="db-area-labels" aria-hidden="true">
        {columns.map((c, i) => (
          <span key={c.start.toISOString()} className={hover === i ? 'on' : ''} style={{ left: `${pct(i)}%` }}>
            {columns.length > 12 && i % Math.ceil(columns.length / 8) !== 0 ? '' : label(c)}
          </span>
        ))}
      </div>
    </div>
  )
}

// Donut of contracts by status, total in the middle
function Donut({ rows, total }) {
  let offset = 0
  return (
    <div className="db-donut">
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="48" className="db-donut-track" />
        {total > 0 &&
          rows
            .filter((r) => r.value)
            .map((r) => {
              const share = (r.value / total) * 100
              const gap = rows.filter((x) => x.value).length > 1 ? 1.2 : 0
              const el = (
                <circle
                  key={r.id}
                  cx="60"
                  cy="60"
                  r="48"
                  pathLength="100"
                  stroke={r.color}
                  strokeDasharray={`${Math.max(0, share - gap)} ${100 - Math.max(0, share - gap)}`}
                  strokeDashoffset={-offset}
                  className="db-donut-slice"
                />
              )
              offset += share
              return el
            })}
      </svg>
      <div className="db-donut-center">
        <strong>{total}</strong>
        <span>contracts</span>
      </div>
    </div>
  )
}

// Hero illustration: a contract with a signature, a pen and a verified badge
function HeroArt() {
  return (
    <svg className="db-hero-art" viewBox="0 0 220 170" aria-hidden="true">
      <defs>
        <linearGradient id="db-art-doc" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#eef4ff" />
        </linearGradient>
        <linearGradient id="db-art-badge" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#22c55e" />
          <stop offset="100%" stopColor="#15803d" />
        </linearGradient>
        <linearGradient id="db-art-pen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#1e3a8a" />
        </linearGradient>
      </defs>
      <circle cx="170" cy="40" r="34" fill="#dbeafe" opacity="0.7" />
      <circle cx="40" cy="140" r="22" fill="#e0e7ff" opacity="0.8" />
      <rect x="62" y="22" width="104" height="132" rx="10" fill="#c7d7fb" opacity="0.55" transform="rotate(6 114 88)" />
      <rect x="56" y="18" width="104" height="132" rx="10" fill="url(#db-art-doc)" stroke="#cbd5e1" />
      <rect x="70" y="34" width="52" height="7" rx="3.5" fill="#2563eb" opacity="0.85" />
      <rect x="70" y="50" width="76" height="5" rx="2.5" fill="#cbd5e1" />
      <rect x="70" y="61" width="68" height="5" rx="2.5" fill="#cbd5e1" />
      <rect x="70" y="72" width="72" height="5" rx="2.5" fill="#cbd5e1" />
      <rect x="70" y="83" width="50" height="5" rx="2.5" fill="#cbd5e1" />
      <path d="M72 122 C 80 104, 88 132, 96 116 S 110 108, 116 120 S 128 126, 140 112" fill="none" stroke="#1e3a8a" strokeWidth="2.6" strokeLinecap="round" className="db-art-sign" />
      <line x1="70" y1="132" x2="146" y2="132" stroke="#94a3b8" strokeDasharray="3 3" />
      <g transform="rotate(38 158 104)">
        <rect x="150" y="64" width="13" height="56" rx="4" fill="url(#db-art-pen)" />
        <path d="M150 120 L163 120 L156.5 134 Z" fill="#1e293b" />
        <rect x="150" y="64" width="13" height="9" rx="3" fill="#93c5fd" />
      </g>
      <circle cx="160" cy="140" r="17" fill="url(#db-art-badge)" stroke="#fff" strokeWidth="3" />
      <path d="M152 140 l5.5 5.5 L168 134" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
