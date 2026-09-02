import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  Lightbulb,
  Pencil,
} from 'lucide-react'
import { discoveryFunctions, type DiscoveryRole, type DiscoveryUseCase } from '../data/discovery'
import { ApiError, apiRequest } from '../lib/api'
import type { DiscoveryItem } from './types'

interface GuidedDiscoveryProps {
  organisationId: string
  assessmentId: string
  canEdit: boolean
}

type DiscoveryDraft = Pick<
  DiscoveryItem,
  'kind' | 'functionId' | 'roleId' | 'name' | 'description' | 'pattern' | 'opportunityType' | 'status' | 'notes'
>

export function GuidedDiscovery({
  organisationId,
  assessmentId,
  canEdit,
}: GuidedDiscoveryProps) {
  const [items, setItems] = useState<DiscoveryItem[]>([])
  const [selectedFunctionId, setSelectedFunctionId] = useState(
    discoveryFunctions[0]?.id ?? '',
  )
  const [selectedRoleId, setSelectedRoleId] = useState(
    discoveryFunctions[0]?.roles[0]?.id ?? '',
  )
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null)
  const [draft, setDraft] = useState<DiscoveryDraft | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selectedFunction =
    discoveryFunctions.find((item) => item.id === selectedFunctionId) ??
    discoveryFunctions[0]
  const selectedRole =
    selectedFunction?.roles.find((item) => item.id === selectedRoleId) ??
    selectedFunction?.roles[0]

  const selectedItems = useMemo(
    () => items.filter((item) => item.status === 'selected'),
    [items],
  )
  const selectedRoleItems = selectedItems.filter((item) => item.kind === 'role')
  const selectedUseCases = selectedItems.filter((item) => item.kind === 'use_case')

  useEffect(() => {
    let cancelled = false
    void apiRequest<{ items: DiscoveryItem[] }>(
      `/api/organisations/${organisationId}/assessments/${assessmentId}/discovery`,
    )
      .then((result) => {
        if (!cancelled) setItems(result.items)
      })
      .catch((loadError) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : 'Starter suggestions could not be loaded',
          )
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [assessmentId, organisationId])

  const selectFunction = (functionId: string) => {
    const nextFunction = discoveryFunctions.find((item) => item.id === functionId)
    setSelectedFunctionId(functionId)
    setSelectedRoleId(nextFunction?.roles[0]?.id ?? '')
  }

  const saveItem = async (
    templateId: string,
    input: DiscoveryDraft,
  ) => {
    if (!canEdit) return
    setSaving(true)
    setError(null)
    const existing = items.find((item) => item.templateId === templateId)
    try {
      const result = await apiRequest<{ item: DiscoveryItem }>(
        `/api/organisations/${organisationId}/assessments/${assessmentId}/discovery/${templateId}`,
        {
          method: 'PUT',
          body: JSON.stringify({
            ...input,
            expectedVersion: existing?.version ?? null,
          }),
        },
      )
      setItems((current) => [
        result.item,
        ...current.filter((item) => item.templateId !== templateId),
      ])
      setEditingTemplateId(null)
      setDraft(null)
    } catch (saveError) {
      setError(
        saveError instanceof ApiError || saveError instanceof Error
          ? saveError.message
          : 'The discovery suggestion could not be saved',
      )
    } finally {
      setSaving(false)
    }
  }

  const saveRole = (role: DiscoveryRole) => {
    void saveItem(role.id, {
      kind: 'role',
      functionId: selectedFunction?.id ?? '',
      roleId: role.id,
      name: role.name,
      description: role.description,
      pattern: 'Starting point for guided discovery',
      opportunityType: null,
      status: 'selected',
      notes: '',
    })
  }

  const toggleUseCase = (useCase: DiscoveryUseCase) => {
    const existing = items.find((item) => item.templateId === useCase.id)
    void saveItem(useCase.id, {
      kind: 'use_case',
      functionId: selectedFunction?.id ?? '',
      roleId: selectedRole?.id ?? '',
      name: useCase.title,
      description: useCase.description,
      pattern: useCase.pattern,
      opportunityType: useCase.type,
      status: existing?.status === 'selected' ? 'dismissed' : 'selected',
      notes: existing?.notes ?? '',
    })
  }

  const beginEditing = (item: DiscoveryItem) => {
    setEditingTemplateId(item.templateId)
    setDraft({
      kind: item.kind,
      functionId: item.functionId,
      roleId: item.roleId,
      name: item.name,
      description: item.description,
      pattern: item.pattern,
      opportunityType: item.opportunityType,
      status: item.status,
      notes: item.notes,
    })
  }

  return (
    <section
      id="guided-discovery"
      className="guided-discovery"
      aria-label="Guided opportunity discovery"
    >
      <header className="guided-discovery-heading">
        <div>
          <span className="panel-label">START HERE</span>
          <h2>Find opportunities before you gather evidence</h2>
          <p>
            Start with a function or role your organisation knows. Latitude will
            show common AI and automation patterns to review, keep or adapt.
          </p>
        </div>
        <span className="discovery-library-stamp">STARTER LIBRARY · NOT YOUR DATA</span>
      </header>

      <div className="discovery-guidance">
        <Lightbulb size={17} aria-hidden="true" />
        <p>
          You do not need to complete the knowledge library first. Use these
          suggestions to create a sensible shortlist, then ask the team only
          for the facts that change the recommendation.
        </p>
      </div>

      {error && (
        <div className="workbench-error" role="alert">
          <CircleAlert size={14} /> {error}
        </div>
      )}

      <div className="guided-discovery-grid">
        <nav className="discovery-function-index" aria-label="Functions">
          <div className="discovery-step-heading">
            <span>1</span>
            <div>
              <strong>Choose a function</strong>
              <small>Where does the work happen?</small>
            </div>
          </div>
          {discoveryFunctions.map((item) => (
            <button
              key={item.id}
              type="button"
              className={item.id === selectedFunction?.id ? 'active' : ''}
              onClick={() => selectFunction(item.id)}
            >
              <strong>{item.name}</strong>
              <small>{item.description}</small>
            </button>
          ))}
        </nav>

        <section className="discovery-role-index">
          <div className="discovery-step-heading">
            <span>2</span>
            <div>
              <strong>Choose a role</strong>
              <small>Whose work should we explore?</small>
            </div>
          </div>
          <p className="discovery-column-intro">
            Pick the closest role. It is a starting point, not a commitment to
            how your organisation is structured.
          </p>
          {selectedFunction?.roles.map((role) => {
            const roleSelected = selectedRoleItems.some(
              (item) => item.templateId === role.id,
            )
            return (
              <article
                key={role.id}
                className={`discovery-role ${selectedRole?.id === role.id ? 'active' : ''}`}
              >
                <button
                  type="button"
                  className="discovery-role-focus"
                  onClick={() => setSelectedRoleId(role.id)}
                >
                  <strong>{role.name}</strong>
                  <small>{role.description}</small>
                </button>
                <button
                  type="button"
                  className={`discovery-select-button ${roleSelected ? 'selected' : ''}`}
                  disabled={!canEdit || loading || saving}
                  onClick={() => saveRole(role)}
                >
                  {roleSelected ? <Check size={13} /> : <PlusIcon />}
                  {roleSelected ? 'Selected' : 'Use this role'}
                </button>
              </article>
            )
          })}
        </section>

        <section className="discovery-use-case-index">
          <div className="discovery-step-heading">
            <span>3</span>
            <div>
              <strong>Review suggested use cases</strong>
              <small>What could be improved?</small>
            </div>
          </div>
          <p className="discovery-column-intro">
            These are common patterns. Select the ones worth discussing and
            adapt the wording to fit your organisation.
          </p>
          {selectedRole?.useCases.map((useCase) => {
            const saved = items.find((item) => item.templateId === useCase.id)
            const selected = saved?.status === 'selected'
            return (
              <article
                key={useCase.id}
                className={`discovery-use-case ${selected ? 'selected' : ''}`}
              >
                <div>
                  <span className="discovery-type">{useCase.type}</span>
                  <h3>{saved?.name ?? useCase.title}</h3>
                  <p>{saved?.description ?? useCase.description}</p>
                  <small>Pattern: {saved?.pattern ?? useCase.pattern}</small>
                  <small>Ask the team: {useCase.suggestedQuestion}</small>
                </div>
                <button
                  type="button"
                  className="discovery-select-button"
                  disabled={!canEdit || loading || saving}
                  onClick={() => toggleUseCase(useCase)}
                >
                  {selected ? <Check size={13} /> : <PlusIcon />}
                  {selected ? 'Added to shortlist' : 'Add to shortlist'}
                </button>
              </article>
            )
          })}
        </section>
      </div>

      <section className="discovery-shortlist">
        <div className="shortlist-heading">
          <div>
            <strong>Your starting shortlist</strong>
            <small>
              {loading
                ? 'Loading saved selections...'
                : `${selectedUseCases.length} use case${selectedUseCases.length === 1 ? '' : 's'} selected`}
            </small>
          </div>
          <span>Next: validate only the assumptions that matter</span>
        </div>
        {!selectedUseCases.length && !selectedRoleItems.length ? (
          <p className="discovery-empty">
            Your shortlist will appear here. Start with a role or use case above.
          </p>
        ) : (
          <div className="shortlist-items">
            {[...selectedRoleItems, ...selectedUseCases].map((item) => (
              <article key={item.templateId} className="shortlist-item">
                <span className="shortlist-mark">
                  {item.kind === 'role' ? 'R' : 'U'}
                </span>
                <div>
                  <strong>{item.name}</strong>
                  <small>{item.kind === 'role' ? 'Role starting point' : item.opportunityType}</small>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => beginEditing(item)}
                  >
                    <Pencil size={13} /> Adapt
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {editingTemplateId && draft && (
        <form
          className="discovery-edit-sheet"
          onSubmit={(event) => {
            event.preventDefault()
            void saveItem(editingTemplateId, draft)
          }}
        >
          <div>
            <span className="panel-label">ADAPT SUGGESTION</span>
            <h3>Make this relevant to your organisation</h3>
            <p>
              Change the name or description now. You can add evidence and
              decisions after the team has confirmed the shortlist.
            </p>
          </div>
          <label>
            Name
            <input
              value={draft.name}
              onChange={(event) =>
                setDraft((current) => current && { ...current, name: event.target.value })
              }
              minLength={2}
              maxLength={160}
              required
            />
          </label>
          <label>
            Description
            <textarea
              value={draft.description}
              onChange={(event) =>
                setDraft(
                  (current) =>
                    current && { ...current, description: event.target.value },
                )
              }
              maxLength={2000}
              rows={3}
            />
          </label>
          <label>
            What do you already know?
            <textarea
              value={draft.notes}
              onChange={(event) =>
                setDraft((current) => current && { ...current, notes: event.target.value })
              }
              placeholder="Optional: add an assumption or a question to validate"
              maxLength={2000}
              rows={2}
            />
          </label>
          <div className="discovery-edit-actions">
            <button
              type="submit"
              className="primary-button"
              disabled={saving || draft.name.trim().length < 2}
            >
              {saving ? 'Saving...' : 'Save adapted suggestion'} <ArrowRight size={15} />
            </button>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setEditingTemplateId(null)
                setDraft(null)
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {!canEdit && (
        <p className="discovery-readonly">
          You have read-only access. You can review the starter library and
          shortlist, but only an owner, admin, consultant or participant can adapt it.
        </p>
      )}
    </section>
  )
}

function PlusIcon() {
  return <span aria-hidden="true">+</span>
}
