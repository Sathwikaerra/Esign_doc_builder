import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { initiateContract } from '../../services/contractService'
import { methodLabels } from '../../constants/workflow'
import { Modal } from '../../components/ui/Overlay'
import { useToast } from '../../components/ui/Toast'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const blank = (list) => list.map(() => ({ name: '', email: '' }))

// Collects reviewer and signer details and creates a contract from the workflow.
export default function InitiateModal({ workflow, onClose }) {
  const navigate = useNavigate()
  const toast = useToast()
  const signers = workflow?.participants.filter((p) => p.kind === 'signer') ?? []
  const reviewers = workflow?.participants.filter((p) => p.kind === 'reviewer') ?? []
  const [values, setValues] = useState({ signer: [], reviewer: [] })
  // Ids of the configured signer roles included in THIS contract only (the workflow itself is never changed)
  const [selected, setSelected] = useState(new Set())
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setValues({ signer: blank(signers), reviewer: blank(reviewers) })
    setSelected(new Set(signers.map((p) => p.id))) // all selected by default
    setSubmitted(false)
  }, [workflow])

  const set = (kind, i, field, v) => setValues((vals) => ({ ...vals, [kind]: vals[kind].map((x, j) => (j === i ? { ...x, [field]: v } : x)) }))
  const toggleSigner = (id) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const invalid = (v) => !v || !v.name.trim() || !EMAIL_RE.test(v.email)

  const submit = async () => {
    setSubmitted(true)
    // Original participant order is kept: filter only, never reorder
    const chosen = signers.map((p, i) => ({ p, v: values.signer[i] })).filter(({ p }) => selected.has(p.id))
    if (chosen.length === 0) {
      toast('Select at least one signer', 'error')
      return
    }
    const chosenValues = chosen.map((c) => c.v)
    if ([...chosenValues, ...values.reviewer].some(invalid)) return
    const emails = [...chosenValues, ...values.reviewer].map((v) => v.email.trim().toLowerCase())
    if (new Set(emails).size !== emails.length) {
      toast('Each reviewer and signer needs a different email address', 'error')
      return
    }
    setBusy(true)
    let contract
    try {
      contract = await initiateContract(workflow, chosenValues, values.reviewer)
    } catch (err) {
      toast(err.message, 'error')
      return
    } finally {
      setBusy(false)
    }
    onClose()
    const failed = contract.invites.filter((i) => !i.emailed)
    const what = reviewers.length ? 'Review link' : 'Signing link'
    if (failed.length) toast(`Contract created, but the invitation email could not be sent to ${failed.map((i) => i.email).join(', ')}. Use "Resend link" on the contract page to share it.`, 'error')
    else toast(`Contract initiated. ${what} emailed to ${contract.invites.map((i) => i.email).join(', ')}.`)
    navigate(`/contracts/${contract.id}`)
  }

  const parallel = workflow?.basic?.signingMethod === 'parallel'
  const subtitle = reviewers.length
    ? `Reviewers get the document first. Once ${reviewers.length === 1 ? 'the reviewer approves' : 'every reviewer approves'}, signers get their signing links${parallel ? '' : ' one after another'}.`
    : parallel
      ? 'Enter the details of each signer. Everyone gets their signing link by email right away.'
      : 'Enter the details of each signer. Each one gets a signing link by email when it is their turn.'

  // selectable: shows a checkbox; unchecked rows are dimmed and their inputs hidden (and not validated)
  const rows = (kind, roles, describe, selectable = false) =>
    roles.map((p, i) => {
      const v = values[kind][i]
      const on = !selectable || selected.has(p.id)
      return (
        <div key={p.id} className="initiate-row" style={on ? undefined : { opacity: 0.55 }}>
          <div className="initiate-label">
            {selectable && (
              <input
                type="checkbox"
                checked={on}
                onChange={() => toggleSigner(p.id)}
                aria-label={`Include ${p.name}`}
                style={{ marginRight: 8 }}
              />
            )}
            <strong>{p.name}</strong>
            <span className="muted small">{describe(p)}</span>
          </div>
          {on && (
            <div className="grid-2">
              <label className="field">
                <span className="field-label">Full name</span>
                <input value={v?.name ?? ''} onChange={(e) => set(kind, i, 'name', e.target.value)} />
                {submitted && !v?.name.trim() && <span className="field-error">Required</span>}
              </label>
              <label className="field">
                <span className="field-label">Email</span>
                <input type="email" value={v?.email ?? ''} onChange={(e) => set(kind, i, 'email', e.target.value)} />
                {submitted && v && !EMAIL_RE.test(v.email) && <span className="field-error">Enter a valid email</span>}
              </label>
            </div>
          )}
        </div>
      )
    })

  return (
    <Modal
      open={!!workflow}
      onClose={onClose}
      title={`Initiate “${workflow?.name}”`}
      subtitle={subtitle}
      width={600}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={submit} disabled={busy}>
            {busy ? 'Initiating…' : 'Initiate Contract'}
          </button>
        </>
      }
    >
      {reviewers.length > 0 && (
        <>
          <h4 className="initiate-section">Reviewers</h4>
          {rows('reviewer', reviewers, () => 'Approves or rejects the document before it goes to the signers')}
          <h4 className="initiate-section">Signers</h4>
        </>
      )}
      {signers.length === 0 && <p className="muted">This workflow has no signers configured.</p>}
      {signers.length > 0 && (
        <p className="muted small">
          {selected.size} of {signers.length} signers selected
          {submitted && selected.size === 0 && <span className="field-error"> — select at least one</span>}
        </p>
      )}
      {rows('signer', signers, (p) => methodLabels(p.methods).join(', '), true)}
    </Modal>
  )
}