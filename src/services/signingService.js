// Public signing API: the token from the emailed link identifies the signer, no login needed.
import { api } from './api'
import { fileNameFrom } from './contractService'

const base = (token) => `/sign/${encodeURIComponent(token)}`

export const getSigning = (token) => api(base(token))

// Signers who still have to sign pass the id of their verified identity check
// kind: undefined = what the page shows, 'original' = the PDF as uploaded, 'current' = with every signature given so far
export async function getSigningDocument(token, challengeId, kind) {
  const params = new URLSearchParams()
  if (challengeId) params.set('challengeId', challengeId)
  if (kind) params.set('kind', kind)
  const query = params.size ? `?${params}` : ''
  const res = await api(`${base(token)}/document${query}`, { raw: true })
  return { blob: await res.blob(), fileName: fileNameFrom(res, 'document.pdf') }
}

// Street address of the signer's location, shown before they sign (the server looks it up again when signing)
export const getLocationAddress = (token, { lat, lng }) => api(`${base(token)}/address`, { method: 'POST', body: { lat, lng } })

// Identity check for a signing method: start returns what the method's window shows next
export const startVerification = (token, body) => api(`${base(token)}/verify/start`, { method: 'POST', body })
export const completeVerification = (token, body) => api(`${base(token)}/verify/complete`, { method: 'POST', body })

// signature: PNG data URL; type: 'draw' | 'type' | 'stamp'; method + challengeId from the check (acceptedName for Clickwrap);
// location { lat, lng, accuracy } and photo (JPEG data URL) when the workflow asks for them
export const signDocument = (token, { signature, type, method, challengeId, acceptedName, location, photo }) =>
  api(`${base(token)}/sign`, { method: 'POST', body: { signature, type, consent: true, method, challengeId, acceptedName, location, photo } })

// Reviewers only: approves the document (comment is optional); signers are invited once every reviewer approves
export const approveDocument = (token, comment) => api(`${base(token)}/approve`, { method: 'POST', body: { comment } })

// A reviewer's decline is a rejection
export const declineDocument = (token, reason) => api(`${base(token)}/decline`, { method: 'POST', body: { reason } })
