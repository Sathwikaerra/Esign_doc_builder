// Template API calls. Workflow participants and signing options are configured separately.
import { api } from './api'
import { emptyDraft } from '../constants/workflow'
import { STARTER_DOCS } from '../constants/docTemplates'
import { DEFAULT_PAGE_SETUP } from '../components/editor/pageSetup'

export const listTemplates = () => api('/templates')

export async function getTemplate(id) {
  try {
    return await api(`/templates/${encodeURIComponent(id)}`)
  } catch (err) {
    if (err.status === 404) return null
    throw err
  }
}

export function saveTemplate(data) {
  const { id, createdAt, updatedAt, ...body } = data
  return id ? api(`/templates/${encodeURIComponent(id)}`, { method: 'PUT', body }) : api('/templates', { method: 'POST', body })
}

export const deleteTemplate = (id) => api(`/templates/${encodeURIComponent(id)}`, { method: 'DELETE' })

// A new template, optionally started from one of the starter documents.
export function emptyTemplate(starterId = 'blank') {
  const starter = STARTER_DOCS.find((d) => d.id === starterId) ?? STARTER_DOCS[0]
  return {
    name: starter.id === 'blank' ? '' : starter.name,
    description: starter.id === 'blank' ? '' : starter.description,
    content: starter.html,
    pageSetup: DEFAULT_PAGE_SETUP,
  }
}

// Keeps template document data separate from workflow settings and participants.
export function draftFromTemplate(tpl) {
  if (!tpl || typeof tpl !== 'object' || typeof tpl.id !== 'string' || !tpl.id || typeof tpl.name !== 'string' || typeof tpl.content !== 'string') {
    throw new Error('The selected template is invalid or missing required document data')
  }

  const draft = emptyDraft()
  return {
    templateId: tpl.id,
    name: tpl.name,
    content: tpl.content,
    pageSetup: tpl.pageSetup ?? DEFAULT_PAGE_SETUP,
    workflowDraft: {
      ...draft,
      name: tpl.name,
      basic: {
        ...draft.basic,
        contractName: tpl.name,
      },
    },
  }
}
