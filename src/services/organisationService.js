// The organisation you are working in: its members and invitations (see backend/src/routes/organisation.js),
// and invitation links (backend/src/routes/invites.js).
import { api } from './api'

// -> { organisation: { id, name, createdAt }, myRole, members: [...], invites: [...] }
export const getOrganisation = () => api('/organisation')
export const renameOrganisation = (name) => api('/organisation', { method: 'PATCH', body: { name } })

// -> { invite, emailed, expiresAt, link? }  (link only when the email could not be sent, e.g. no SMTP in development)
export const inviteMember = (email, role) => api('/organisation/invites', { method: 'POST', body: { email, role } })
export const resendInvite = (id) => api(`/organisation/invites/${id}/resend`, { method: 'POST' })
export const cancelInvite = (id) => api(`/organisation/invites/${id}`, { method: 'DELETE' })

export const changeMemberRole = (userId, role) => api(`/organisation/members/${userId}`, { method: 'PATCH', body: { role } })
// Removing someone else -> null. Leaving (your own id) -> { token, user } in another of your organisations
export const removeMember = (userId) => api(`/organisation/members/${userId}`, { method: 'DELETE' })

// Invitation links
export const getInvite = (token) => api(`/invites/${encodeURIComponent(token)}`)
export const acceptInviteAsNewUser = (token, { name, password }) =>
  api(`/invites/${encodeURIComponent(token)}/accept-new`, { method: 'POST', body: { name: name.trim(), password } })
export const acceptInvite = (token) => api(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' })
