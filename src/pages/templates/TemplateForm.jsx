import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { emptyTemplate, getTemplate, saveTemplate } from '../../services/templateService'
import DocEditor from '../../components/editor/DocEditor'
import { DEFAULT_PAGE_SETUP } from '../../components/editor/pageSetup'
import Icon from '../../components/ui/Icon'
import { EmptyState, Field } from '../../components/ui/Controls'
import { useToast } from '../../components/ui/Toast'

const BASE_FIELDS = ['Contract Name', 'Contract ID', "Today's Date", 'Executor Name', 'Expiry Date']

function problems(t) {
  return t.name.trim() ? [] : ['Template name is required']
}

export default function TemplateForm() {
  const { id } = useParams()
  const isNew = !id
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const [tpl, setTpl] = useState(() => (isNew ? { ...emptyTemplate(location.state?.starter), ...location.state?.imported } : null))
  const [view, setView] = useState('document')
  const [notFound, setNotFound] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (isNew) return
    getTemplate(id)
      .then((t) => (t ? setTpl(t) : setNotFound(true)))
      .catch((err) => {
        setNotFound(true)
        toast(err.message, 'error')
      })
  }, [id])

  const fields = useMemo(() => {
    if (!tpl) return BASE_FIELDS
    const people = (tpl.participants ?? []).filter((p) => p.kind === 'signer').flatMap((p) => [`${p.name} Name`, `${p.name} Email`])
    return [...BASE_FIELDS, ...people]
  }, [tpl?.participants])

  if (notFound)
    return (
      <div className="page">
        <EmptyState title="Template not found" message="It may have been deleted." />
      </div>
    )
  if (!tpl) return <div className="page loading-text">Loading template…</div>

  const set = (patch) => {
    setTpl((t) => ({ ...t, ...patch }))
    setDirty(true)
  }
  const errors = problems(tpl)
  const parties = (tpl.participants ?? []).filter((p) => p.kind !== 'reviewer').map((p) => p.name)

  const save = async (andUse) => {
    setSubmitted(true)
    if (errors.length) {
      setView('details')
      toast(errors[0], 'error')
      return
    }
    setSaving(true)
    let saved
    try {
      saved = await saveTemplate(tpl)
    } catch (err) {
      toast(err.message, 'error')
      return
    } finally {
      setSaving(false)
    }
    setDirty(false)
    toast(isNew ? 'Template created' : 'Template saved')
    if (andUse) navigate('/workflows/new', { state: { templateId: saved.id } })
    else if (isNew) navigate(`/templates/${saved.id}`, { replace: true })
    else setTpl(saved)
  }

  const leave = () => {
    if (!dirty || window.confirm('Leave without saving? Your changes will be lost.')) navigate('/templates')
  }

  return (
    <div className="page template-page">
      <div className="doc-titlebar card">
        <button className="icon-btn" onClick={leave} aria-label="Back to templates">
          <Icon name="arrowLeft" />
        </button>
        <span className="doc-file-icon">
          <Icon name="file" size={20} />
        </span>
        <div className="doc-title">
          <input value={tpl.name} placeholder="Untitled template" onChange={(e) => set({ name: e.target.value })} aria-label="Template name" />
          <span className="muted small">{dirty ? 'Unsaved changes' : isNew ? 'New template' : 'All changes saved'}</span>
        </div>
        <div className="view-switch">
          <button className={view === 'document' ? 'on' : ''} onClick={() => setView('document')}>
            <Icon name="file" size={15} /> Document
          </button>
          <button className={view === 'details' ? 'on' : ''} onClick={() => setView('details')}>
            <Icon name="file" size={15} /> Template Details
            {submitted && errors.length > 0 && <span className="dot warn" />}
          </button>
        </div>
        <div className="doc-title-actions">
          <button className="btn soft" onClick={() => save(true)} disabled={saving}>
            Save &amp; Use
          </button>
          <button className="btn primary" onClick={() => save(false)} disabled={saving}>
            <Icon name="save" size={16} /> {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      <div hidden={view !== 'document'}>
        <DocEditor
          content={tpl.content}
          onChange={(html) => set({ content: html })}
          pageSetup={tpl.pageSetup ?? DEFAULT_PAGE_SETUP}
          onPageSetupChange={(pageSetup) => set({ pageSetup })}
          fields={fields}
          parties={parties}
        />
      </div>

      {view === 'details' && (
        <section className="card pad form-card">
          <h3 className="form-heading">Template Details</h3>
          <Field
            label="Template Name"
            required
            value={tpl.name}
            placeholder="e.g. Home Loan Agreement"
            error={submitted && !tpl.name.trim() ? 'Template name is required' : ''}
            onChange={(e) => set({ name: e.target.value })}
          />
          <Field
            label="Description"
            as="textarea"
            rows={2}
            placeholder="When should this template be used?"
            value={tpl.description ?? ''}
            onChange={(e) => set({ description: e.target.value })}
          />
        </section>
      )}
    </div>
  )
}
