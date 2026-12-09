import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../context/AuthContext'
import {
  cancelInvite,
  changeMemberRole,
  getOrganisation,
  inviteMember,
  removeMember,
  renameOrganisation,
  resendInvite,
} from '../services/organisationService'
import { formatDateTime } from '../utils/format'
import Icon from '../components/ui/Icon'
import { CopyButton, EmptyState, Field, PageTitle } from '../components/ui/Controls'
import { Modal } from '../components/ui/Overlay'
import { useToast } from '../components/ui/Toast'

const roleLabel = (role) => (role === 'admin' ? 'Admin' : 'Member')

export default function Organisation() {
  const toast = useToast()
  const { refreshUser, openInOrganisation } = useAuth()
  const [data, setData] = useState(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [invite, setInvite] = useState({ email: '', role: 'member' })
  const [inviteLink, setInviteLink] = useState(null) // { email, link } when the email could not be sent
  const [confirm, setConfirm] = useState(null) // { kind: 'remove' | 'leave' | 'cancel', target }

  const load = useCallback(
    () =>
      getOrganisation().then(
        (d) => {
          setData(d)
          setName(d.organisation.name)
        },
        (err) => toast(err.message, 'error'),
      ),
    [toast],
  )
  useEffect(() => {
    load()
  }, [load])

  const isAdmin = data?.myRole === 'admin'

  async function run(action, success) {
    setBusy(true)
    try {
      const result = await action()
      if (success) toast(success, 'success')
      return result
    } catch (err) {
      toast(err.message, 'error')
      return undefined
    } finally {
      setBusy(false)
    }
  }

  async function saveName(e) {
    e.preventDefault()
    if (!name.trim() || name.trim() === data.organisation.name) return
    const ok = await run(() => renameOrganisation(name.trim()), 'Organisation renamed')
    if (ok) {
      await load()
      refreshUser().catch(() => {})
    }
  }

  async function sendInvite(e) {
    e.preventDefault()
    const email = invite.email.trim()
    const result = await run(() => inviteMember(email, invite.role))
    if (!result) return
    setInviting(false)
    setInvite({ email: '', role: 'member' })
    if (result.link) setInviteLink({ email, link: result.link })
    else toast(`Invitation emailed to ${email}`, 'success')
    load()
  }

  async function resend(i) {
    const result = await run(() => resendInvite(i.id))
    if (!result) return
    if (result.link) setInviteLink({ email: i.email, link: result.link })
    else toast(`New invitation emailed to ${i.email}`, 'success')
    load()
  }

  async function setRole(member, role) {
    if (role === member.role) return
    const ok = await run(() => changeMemberRole(member.id, role), `${member.name} is now ${role === 'admin' ? 'an admin' : 'a member'}`)
    if (ok !== undefined) {
      await load()
      if (member.isMe) refreshUser().catch(() => {})
    }
  }

  async function confirmAction() {
    const { kind, target } = confirm
    if (kind === 'cancel') {
      if ((await run(() => cancelInvite(target.id), 'Invitation cancelled')) !== undefined) load()
    } else if (kind === 'remove') {
      if ((await run(() => removeMember(target.id), `${target.name} was removed`)) !== undefined) load()
    } else if (kind === 'leave') {
      const session = await run(() => removeMember(target.id))
      if (session) openInOrganisation(session) // reloads the app in another of your organisations
      return
    }
    setConfirm(null)
  }

  if (!data) {
    return (
      <div className="page">
        <PageTitle title="Organisation" crumbs={['Settings', 'Organisation']} />
        <section className="card pad">
          <span className="skeleton" />
        </section>
      </div>
    )
  }

  const { organisation, members, invites } = data
  const me = members.find((m) => m.isMe)

  return (
    <div className="page">
      <PageTitle title="Organisation" crumbs={['Settings', 'Organisation']} />
      <p className="muted dev-intro">
        Everyone in <b>{organisation.name}</b> shares its workflows, templates, contracts, API keys and webhook. People can belong to several
        organisations and switch between them from the organisation menu in the header.
      </p>

      {/* ---------- Details ---------- */}
      <section className="card pad dev-card">
        <div className="dev-head">
          <span className="dev-icon">
            <Icon name="building" size={18} />
          </span>
          <div>
            <h3>Details</h3>
            <p className="muted small">The name appears on signing emails, signed PDFs and the audit trail.</p>
          </div>
        </div>
        <form className="org-name-form" onSubmit={saveName}>
          <Field label="Organisation name" value={name} maxLength={200} onChange={(e) => setName(e.target.value)} disabled={!isAdmin || busy} />
          {isAdmin && (
            <button className="btn primary sm" disabled={busy || !name.trim() || name.trim() === organisation.name}>
              Save
            </button>
          )}
        </form>
        <p className="muted small org-meta">
          Organisation ID <code>{organisation.id}</code>
          <CopyButton text={organisation.id} onCopied={() => toast('Organisation ID copied')} /> · created {formatDateTime(organisation.createdAt)} · your
          role: <b>{roleLabel(data.myRole)}</b>
        </p>
      </section>

      {/* ---------- Members ---------- */}
      <section className="card dev-card">
        <div className="dev-head pad-x">
          <span className="dev-icon">
            <Icon name="user" size={18} />
          </span>
          <div>
            <h3>Members ({members.length})</h3>
            <p className="muted small">Admins can invite people, change roles and remove members. Members can use everything else.</p>
          </div>
          {isAdmin && (
            <button className="btn primary sm" onClick={() => setInviting(true)}>
              <Icon name="plus" size={15} /> Invite member
            </button>
          )}
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Joined</th>
                <th>Last sign-in</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="strong">
                    {m.name} {m.isMe && <span className="badge soft">You</span>}
                  </td>
                  <td>{m.email}</td>
                  <td>
                    {isAdmin ? (
                      <select className="org-role" value={m.role} onChange={(e) => setRole(m, e.target.value)} disabled={busy} aria-label={`Role of ${m.name}`}>
                        <option value="admin">Admin</option>
                        <option value="member">Member</option>
                      </select>
                    ) : (
                      <span className={`badge ${m.role === 'admin' ? 'solid' : 'inactive'}`}>{roleLabel(m.role)}</span>
                    )}
                  </td>
                  <td>{formatDateTime(m.joinedAt)}</td>
                  <td>{m.lastLoginAt ? formatDateTime(m.lastLoginAt) : <span className="muted">Never</span>}</td>
                  <td className="actions">
                    {m.isMe ? (
                      <button className="link-btn dev-danger" onClick={() => setConfirm({ kind: 'leave', target: m })} disabled={busy}>
                        Leave
                      </button>
                    ) : (
                      isAdmin && (
                        <button className="link-btn dev-danger" onClick={() => setConfirm({ kind: 'remove', target: m })} disabled={busy}>
                          Remove
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ---------- Pending invitations ---------- */}
      {(isAdmin || invites.length > 0) && (
        <section className="card dev-card">
          <div className="dev-head pad-x">
            <span className="dev-icon">
              <Icon name="mail" size={18} />
            </span>
            <div>
              <h3>Pending invitations</h3>
              <p className="muted small">Invitation links work once and expire after 7 days. Resending sends a new link and stops the old one.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Invited</th>
                  <th>Expires</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {invites.map((i) => (
                  <tr key={i.id}>
                    <td className="strong">{i.email}</td>
                    <td>{roleLabel(i.role)}</td>
                    <td>
                      {formatDateTime(i.createdAt)}
                      {i.invitedBy && <div className="muted small">by {i.invitedBy}</div>}
                    </td>
                    <td>{i.expired ? <span className="badge inactive">Expired</span> : formatDateTime(i.expiresAt)}</td>
                    <td className="actions">
                      {isAdmin && (
                        <>
                          <button className="link-btn" onClick={() => resend(i)} disabled={busy}>
                            Resend
                          </button>{' '}
                          <button className="link-btn dev-danger" onClick={() => setConfirm({ kind: 'cancel', target: i })} disabled={busy}>
                            Cancel
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {invites.length === 0 && <EmptyState title="No pending invitations" message="Invite colleagues so they can work in this organisation." />}
          </div>
        </section>
      )}

      {/* ---------- Invite ---------- */}
      <Modal
        open={inviting}
        onClose={() => setInviting(false)}
        title="Invite a member"
        subtitle={`They get an email with a link to join ${organisation.name}. Someone without an account creates one from the link.`}
        width={480}
        footer={
          <>
            <button className="btn" onClick={() => setInviting(false)}>
              Cancel
            </button>
            <button className="btn primary" form="org-invite-form" disabled={busy || !invite.email.trim()}>
              {busy ? 'Sending…' : 'Send invitation'}
            </button>
          </>
        }
      >
        <form id="org-invite-form" className="org-invite-form" onSubmit={sendInvite}>
          <Field
            label="Email"
            required
            type="email"
            autoFocus
            placeholder="name@company.com"
            value={invite.email}
            onChange={(e) => setInvite((v) => ({ ...v, email: e.target.value }))}
          />
          <Field label="Role">
            <select value={invite.role} onChange={(e) => setInvite((v) => ({ ...v, role: e.target.value }))}>
              <option value="member">Member: uses workflows, templates and contracts</option>
              <option value="admin">Admin: also manages members and the organisation</option>
            </select>
          </Field>
        </form>
      </Modal>

      {/* ---------- Link to pass on when no email could be sent ---------- */}
      <Modal
        open={!!inviteLink}
        onClose={() => setInviteLink(null)}
        title="Share this invitation link"
        subtitle={`Email is not set up on the server, so nothing was sent to ${inviteLink?.email}. Send them this link yourself; it works once.`}
        width={520}
        footer={
          <button className="btn primary" onClick={() => setInviteLink(null)}>
            Done
          </button>
        }
      >
        <div className="dev-secret">
          <code>{inviteLink?.link}</code>
          <CopyButton text={inviteLink?.link ?? ''} onCopied={() => toast('Link copied', 'success')} />
        </div>
      </Modal>

      {/* ---------- Confirmations ---------- */}
      <Modal
        open={!!confirm}
        onClose={() => setConfirm(null)}
        title={
          confirm?.kind === 'leave'
            ? `Leave ${organisation.name}?`
            : confirm?.kind === 'remove'
              ? `Remove ${confirm?.target.name}?`
              : `Cancel the invitation for ${confirm?.target.email}?`
        }
        subtitle={
          confirm?.kind === 'leave'
            ? `You lose access to its workflows, templates and contracts until an admin invites you again.${
                me?.role === 'admin' ? ' If you are its only admin, make someone else an admin first.' : ''
              }`
            : confirm?.kind === 'remove'
              ? `${confirm?.target.name} loses access to this organisation straight away. Their account and other organisations are not affected.`
              : 'The link in their email stops working.'
        }
        width={460}
        footer={
          <>
            <button className="btn" onClick={() => setConfirm(null)}>
              Keep
            </button>
            <button className="btn primary dev-danger-btn" disabled={busy} onClick={confirmAction}>
              {confirm?.kind === 'leave' ? 'Leave' : confirm?.kind === 'remove' ? 'Remove' : 'Cancel invitation'}
            </button>
          </>
        }
      />
    </div>
  )
}
