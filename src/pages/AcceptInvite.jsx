import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { acceptInvite, acceptInviteAsNewUser, getInvite } from '../services/organisationService'
import AuthLayout, { PasswordField, Spinner, TextField } from '../components/auth/AuthLayout'
import Icon from '../components/ui/Icon'

/*
 * /invite/:token, the link in an organisation invitation email.
 *   - no account for the invited email yet -> create one here (name + password) and join
 *   - account exists, not signed in        -> sign in, which brings you back here
 *   - signed in as the invited email       -> accept, and the organisation opens
 *   - signed in as someone else            -> sign out first
 */
export default function AcceptInvite() {
  const { token } = useParams()
  const navigate = useNavigate()
  const { user, isAuthenticated, logout, openInOrganisation } = useAuth()
  const [invite, setInvite] = useState(undefined) // undefined = loading, null = failed
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ name: '', password: '', confirm: '' })

  useEffect(() => {
    getInvite(token).then(setInvite, (err) => {
      setError(err.message)
      setInvite(null)
    })
  }, [token])

  const sameEmail = isAuthenticated && invite && user?.email?.toLowerCase() === invite.email.toLowerCase()
  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const weakPassword = form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/\d/.test(form.password)

  async function join(action) {
    setError('')
    setBusy(true)
    try {
      openInOrganisation(await action()) // reloads the app in the new organisation
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const createAccount = (e) => {
    e.preventDefault()
    if (weakPassword) return setError('Password must be at least 8 characters, with letters and numbers')
    if (form.password !== form.confirm) return setError('The passwords do not match')
    join(() => acceptInviteAsNewUser(token, form))
  }

  if (invite === undefined) {
    return (
      <AuthLayout>
        <div className="auth-form">
          <Spinner size={24} />
          <p className="muted">Opening your invitation…</p>
        </div>
      </AuthLayout>
    )
  }

  if (invite === null) {
    return (
      <AuthLayout>
        <div className="auth-form">
          <h1>Invitation unavailable</h1>
          <div className="auth-alert error" role="alert">
            <Icon name="alert" size={16} /> {error}
          </div>
          <p className="auth-switch">
            <Link to={isAuthenticated ? '/dashboard' : '/login'}>{isAuthenticated ? 'Go to the dashboard' : 'Sign in'}</Link>
          </p>
        </div>
      </AuthLayout>
    )
  }

  const roleText = invite.role === 'admin' ? 'an admin' : 'a member'
  const header = (
    <>
      <h1>Join {invite.organisation.name}</h1>
      <p className="auth-sub">
        {invite.invitedBy ? `${invite.invitedBy} invited` : 'You have been invited'} <b>{invite.email}</b> to join as {roleText}. You will share its
        workflows, templates and contracts.
      </p>
      <div className="invite-org">
        <Icon name="building" />
        <div>
          <strong>{invite.organisation.name}</strong>
          <span className="muted small">Role: {invite.role === 'admin' ? 'Admin' : 'Member'}</span>
        </div>
      </div>
      {error && (
        <div className="auth-alert error" role="alert">
          <Icon name="alert" size={16} /> {error}
        </div>
      )}
    </>
  )

  // Signed in as the invited person
  if (sameEmail) {
    return (
      <AuthLayout>
        <div className="auth-form">
          {header}
          <button className="btn primary block auth-submit" disabled={busy} onClick={() => join(() => acceptInvite(token))}>
            {busy ? (
              <>
                <Spinner /> Joining…
              </>
            ) : (
              `Accept and open ${invite.organisation.name}`
            )}
          </button>
          <p className="auth-switch">
            You keep your other organisations and can switch between them from the header. <Link to="/dashboard">Not now</Link>
          </p>
        </div>
      </AuthLayout>
    )
  }

  // Signed in as someone else
  if (isAuthenticated) {
    return (
      <AuthLayout>
        <div className="auth-form">
          {header}
          <div className="auth-alert warn" role="status">
            <Icon name="info" size={16} /> You are signed in as {user?.email}. This invitation is for {invite.email}.
          </div>
          <button
            className="btn primary block auth-submit"
            onClick={() => {
              logout()
              setError('')
            }}
          >
            Sign out and continue as {invite.email}
          </button>
          <p className="auth-switch">
            <Link to="/dashboard">Back to the dashboard</Link>
          </p>
        </div>
      </AuthLayout>
    )
  }

  // Has an account: sign in, then come back to this page
  if (invite.accountExists) {
    return (
      <AuthLayout>
        <div className="auth-form">
          {header}
          <button className="btn primary block auth-submit" onClick={() => navigate('/login', { state: { from: { pathname: `/invite/${token}` } } })}>
            Sign in to accept
          </button>
          <div className="auth-note">
            <Icon name="info" size={15} />
            <span>Sign in as {invite.email}. You will come back here to accept the invitation.</span>
          </div>
        </div>
      </AuthLayout>
    )
  }

  // New to Esign Builder: create the account from the invitation
  return (
    <AuthLayout>
      <form className="auth-form" onSubmit={createAccount}>
        {header}
        <TextField label="Work email" icon="mail" type="email" value={invite.email} disabled readOnly />
        <TextField label="Full name" icon="user" value={form.name} onChange={update('name')} autoComplete="name" disabled={busy} required autoFocus />
        <PasswordField
          value={form.password}
          onChange={update('password')}
          autoComplete="new-password"
          disabled={busy}
          hint={
            <span className={form.password ? (weakPassword ? 'hint-bad' : 'hint-good') : ''}>
              <Icon name={form.password && !weakPassword ? 'checkCircle' : 'info'} size={13} /> At least 8 characters, with letters and numbers
            </span>
          }
        />
        <PasswordField label="Confirm password" value={form.confirm} onChange={update('confirm')} autoComplete="new-password" disabled={busy} />
        <button className="btn primary block auth-submit" disabled={busy || !form.name.trim()}>
          {busy ? (
            <>
              <Spinner /> Creating your account…
            </>
          ) : (
            'Create account and join'
          )}
        </button>
        <p className="auth-switch">
          Already have an account with another email? Ask the admin to invite that email instead.
        </p>
      </form>
    </AuthLayout>
  )
}
