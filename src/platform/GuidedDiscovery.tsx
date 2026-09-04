import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  CircleAlert,
  Lightbulb,
  Pencil,
  Sparkles,
} from 'lucide-react'
import {
  discoveryFunctions,
  type DiscoveryFunction,
  type DiscoveryRole,
  type DiscoveryType,
  type DiscoveryUseCase,
} from '../data/discovery'
import { ApiError, apiRequest } from '../lib/api'
import type { DiscoveryItem } from './types'

function createOperationId(prefix: string) {
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
  return `${prefix}:${random}`
}

interface GuidedDiscoveryProps {
  organisationId: string
  assessmentId: string
  canEdit: boolean
}

interface GeneratedRole extends DiscoveryRole {
  functionId: string
}

type DiscoveryDraft = Pick<
  DiscoveryItem,
  'kind' | 'functionId' | 'roleId' | 'name' | 'description' | 'pattern' | 'suggestedQuestion' | 'opportunityType' | 'status' | 'notes'
>

type CustomUseCaseDraft = Omit<DiscoveryUseCase, 'id'>
type CustomFunctionDraft = Pick<DiscoveryFunction, 'name' | 'description'>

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
  const [customRoleOpen, setCustomRoleOpen] = useState(false)
  const [customRoleDraft, setCustomRoleDraft] = useState({
    name: '',
    description: '',
  })
  const [customFunctionOpen, setCustomFunctionOpen] = useState(false)
  const [customFunctionDraft, setCustomFunctionDraft] = useState<CustomFunctionDraft>({
    name: '',
    description: '',
  })
  const [customUseCaseOpen, setCustomUseCaseOpen] = useState(false)
  const [customUseCaseDraft, setCustomUseCaseDraft] = useState<CustomUseCaseDraft>({
    title: '',
    description: '',
    pattern: '',
    type: 'AI + Automation',
    suggestedQuestion: '',
  })
  const [generatedRole, setGeneratedRole] = useState<GeneratedRole | null>(null)
  const [selectedGeneratedUseCaseIds, setSelectedGeneratedUseCaseIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [scribeOpen, setScribeOpen] = useState(true)
  const [scribeTitle, setScribeTitle] = useState('')
  const [scribeRole, setScribeRole] = useState('')
  const [scribeNotes, setScribeNotes] = useState('')
  const [scribeType, setScribeType] = useState<DiscoveryType>('AI + Automation')

  const customFunctions = useMemo(
    () =>
      items
        .filter((item) => item.kind === 'function')
        .map<DiscoveryFunction>((item) => ({
          id: item.templateId,
          name: item.name,
          description: item.description,
          roles: items
            .filter(
              (role) =>
                role.kind === 'role' && role.functionId === item.templateId,
            )
            .map<DiscoveryRole>((role) => ({
              id: role.templateId,
              name: role.name,
              description: role.description,
              useCases: [],
            })),
        })),
    [items],
  )
  const availableFunctions = useMemo(
    () => [...discoveryFunctions, ...customFunctions],
    [customFunctions],
  )
  const selectedFunction = useMemo(
    () =>
      availableFunctions.find((item) => item.id === selectedFunctionId) ??
      availableFunctions[0],
    [availableFunctions, selectedFunctionId],
  )
  const customRoles = useMemo(() => {
    if (!selectedFunction) return []
    const builtInRoleIds = new Set(selectedFunction.roles.map((role) => role.id))
    return items
      .filter(
        (item) =>
          item.kind === 'role' &&
          item.functionId === selectedFunction.id &&
          !builtInRoleIds.has(item.templateId),
      )
      .map<DiscoveryRole>((item) => ({
        id: item.templateId,
        name: item.name,
        description: item.description,
        useCases:
          generatedRole?.id === item.templateId
            ? generatedRole.useCases
            : items
                .filter(
                  (useCase) =>
                    useCase.kind === 'use_case' &&
                    useCase.roleId === item.templateId,
                )
                .map((useCase) => ({
                  id: useCase.templateId,
                  title: useCase.name,
                  description: useCase.description,
                  pattern: useCase.pattern,
                  type: useCase.opportunityType ?? 'AI',
                  suggestedQuestion: useCase.suggestedQuestion,
                })),
      }))
  }, [generatedRole, items, selectedFunction])
  const availableRoles = useMemo(() => {
    if (!selectedFunction) return []
    const roles = [...selectedFunction.roles, ...customRoles]
    const shouldAppendGenerated =
      generatedRole &&
      generatedRole.functionId === selectedFunction.id &&
      !roles.some((role) => role.id === generatedRole.id)
    return shouldAppendGenerated ? [...roles, generatedRole] : roles
  }, [customRoles, generatedRole, selectedFunction])
  const selectedRole = useMemo(
    () =>
      availableRoles.find((item) => item.id === selectedRoleId) ??
      availableRoles[0],
    [availableRoles, selectedRoleId],
  )
  const selectedRoleWithCustomUseCases = useMemo(() => {
    if (!selectedRole) return undefined
    const starterUseCaseIds = new Set(selectedRole.useCases.map((useCase) => useCase.id))
    const customUseCases = items
      .filter(
        (item) =>
          item.kind === 'use_case' &&
          item.roleId === selectedRole.id &&
          !starterUseCaseIds.has(item.templateId),
      )
      .map<DiscoveryUseCase>((item) => ({
        id: item.templateId,
        title: item.name,
        description: item.description,
        pattern: item.pattern,
        type: item.opportunityType ?? 'AI',
        suggestedQuestion: item.suggestedQuestion,
      }))
    return {
      ...selectedRole,
      useCases: [...selectedRole.useCases, ...customUseCases],
    }
  }, [items, selectedRole])

  const selectedItems = useMemo(
    () =>
      items.filter(
        (item) => item.status === 'selected' && item.kind !== 'function',
      ),
    [items],
  )
  const selectedRoleItems = selectedItems.filter((item) => item.kind === 'role')
  const selectedUseCases = selectedItems.filter((item) => item.kind === 'use_case')
  const roleNames = useMemo(() => {
    const names = new Map<string, string>()
    discoveryFunctions.forEach((discoveryFunction) => {
      discoveryFunction.roles.forEach((role) => names.set(role.id, role.name))
    })
    items
      .filter((item) => item.kind === 'role')
      .forEach((item) => names.set(item.roleId, item.name))
    return names
  }, [items])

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
    const nextFunction = availableFunctions.find((item) => item.id === functionId)
    setSelectedFunctionId(functionId)
    setSelectedRoleId(nextFunction?.roles[0]?.id ?? '')
    setCustomRoleOpen(false)
    setCustomFunctionOpen(false)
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

  const handleScribeSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canEdit || !selectedFunction || !scribeTitle.trim()) return
    const cleanTitle = scribeTitle.trim()
    const roleId = scribeRole || selectedRole?.id || selectedFunction.roles[0]?.id || 'general-role'
    const templateId = `scribe-${roleId}-${slugify(cleanTitle)}`
    await saveItem(templateId, {
      kind: 'use_case',
      functionId: selectedFunction.id,
      roleId,
      name: cleanTitle,
      description: scribeNotes.trim() || `Identified during discovery workshop for ${selectedFunction.name}.`,
      pattern: 'Live discovery interview capture',
      suggestedQuestion: `Confirm volume, operational impact, and current tooling for ${cleanTitle}.`,
      opportunityType: scribeType,
      status: 'selected',
      notes: scribeNotes.trim(),
    })
    setScribeTitle('')
    setScribeNotes('')
  }

  const saveRole = (role: DiscoveryRole) => {
    const existing = items.find((item) => item.templateId === role.id)
    void saveItem(role.id, {
      kind: 'role',
      functionId: selectedFunction?.id ?? '',
      roleId: role.id,
      name: role.name,
      description: role.description,
      pattern: 'Starting point for guided discovery',
      suggestedQuestion: '',
      opportunityType: null,
      status: existing?.status === 'selected' ? 'dismissed' : 'selected',
      notes: '',
    })
  }

  const addCustomFunction = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canEdit) return
    const name = customFunctionDraft.name.trim()
    const description = customFunctionDraft.description.trim()
    if (name.length < 2 || description.length < 2) return

    const functionId = `custom-function-${slugify(name)}`
    await saveItem(functionId, {
      kind: 'function',
      functionId,
      roleId: functionId,
      name,
      description,
      pattern: 'Custom organisational function',
      suggestedQuestion: '',
      opportunityType: null,
      status: 'selected',
      notes: '',
    })
    setSelectedFunctionId(functionId)
    setSelectedRoleId('')
    setCustomFunctionDraft({ name: '', description: '' })
    setCustomFunctionOpen(false)
    setCustomRoleOpen(false)
  }

  const generateRoleSuggestions = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canEdit || !selectedFunction) return
    const roleName = customRoleDraft.name.trim()
    const roleDescription = customRoleDraft.description.trim()
    if (roleName.length < 2 || roleDescription.length < 2) return

    setGenerating(true)
    setError(null)
    const roleId = `custom-${selectedFunction.id}-${slugify(roleName)}`
    try {
      const result = await apiRequest<{
        result: { suggestions: Omit<DiscoveryUseCase, 'id'>[] }
        model: string
      }>(
        `/api/organisations/${organisationId}/assessments/${assessmentId}/discovery/suggestions`,
        {
          method: 'POST',
          body: JSON.stringify({
            functionId: selectedFunction.id,
            functionName: selectedFunction.name,
            functionDescription: selectedFunction.description,
            roleName,
            roleDescription,
          }),
        },
      )
      const role: GeneratedRole = {
        id: roleId,
        functionId: selectedFunction.id,
        name: roleName,
        description: roleDescription,
        useCases: result.result.suggestions.map((suggestion, index) => ({
          ...suggestion,
          id: `${roleId}-use-case-${index + 1}`,
        })),
      }
      setGeneratedRole(role)
      setSelectedGeneratedUseCaseIds(new Set(role.useCases.map((useCase) => useCase.id)))
      setSelectedRoleId(role.id)
      setCustomRoleOpen(false)
      setCustomRoleDraft({ name: '', description: '' })
    } catch (generationError) {
      setError(
        generationError instanceof ApiError || generationError instanceof Error
          ? generationError.message
          : 'AI suggestions could not be generated',
      )
    } finally {
      setGenerating(false)
    }
  }

  const toggleUseCase = (useCase: DiscoveryUseCase) => {
    if (generatedRole?.id === selectedRole?.id && generatedRole.useCases.some((item) => item.id === useCase.id)) {
      setSelectedGeneratedUseCaseIds((current) => {
        const next = new Set(current)
        if (next.has(useCase.id)) next.delete(useCase.id)
        else next.add(useCase.id)
        return next
      })
      return
    }
    const existing = items.find((item) => item.templateId === useCase.id)
    void saveItem(useCase.id, {
      kind: 'use_case',
      functionId: selectedFunction?.id ?? '',
      roleId: selectedRole?.id ?? '',
      name: useCase.title,
      description: useCase.description,
      pattern: useCase.pattern,
      suggestedQuestion: useCase.suggestedQuestion,
      opportunityType: useCase.type,
      status: existing?.status === 'selected' ? 'dismissed' : 'selected',
      notes: existing?.notes ?? '',
    })
  }

  const applyGeneratedRoleSuggestions = async () => {
    if (!canEdit || !generatedRole || !selectedFunction || saving) return
    const selectedSuggestions = generatedRole.useCases.filter((useCase) => selectedGeneratedUseCaseIds.has(useCase.id))
    if (!selectedSuggestions.length) {
      setError('Select at least one generated use case before applying the role.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await apiRequest(
        `/api/organisations/${organisationId}/assessments/${assessmentId}/discovery/role-suggestions/batch`,
        {
          method: 'POST',
          body: JSON.stringify({
            operationId: createOperationId('role-suggestions'),
            role: {
              templateId: generatedRole.id,
              kind: 'role',
              functionId: selectedFunction.id,
              roleId: generatedRole.id,
              name: generatedRole.name,
              description: generatedRole.description,
              pattern: 'AI-drafted starting point for guided discovery',
              suggestedQuestion: '',
              opportunityType: null,
              status: 'selected',
              notes: '',
              expectedVersion: items.find((item) => item.templateId === generatedRole.id)?.version,
            },
            suggestions: selectedSuggestions.map((suggestion) => ({
              templateId: suggestion.id,
              kind: 'use_case',
              functionId: selectedFunction.id,
              roleId: generatedRole.id,
              name: suggestion.title,
              description: suggestion.description,
              pattern: suggestion.pattern,
              suggestedQuestion: suggestion.suggestedQuestion,
              opportunityType: suggestion.type,
              status: 'selected',
              notes: '',
              expectedVersion: items.find((item) => item.templateId === suggestion.id)?.version,
            })),
          }),
        },
      )
      const refreshed = await apiRequest<{ items: DiscoveryItem[] }>(
        `/api/organisations/${organisationId}/assessments/${assessmentId}/discovery`,
      )
      setItems(refreshed.items)
      setGeneratedRole(null)
      setSelectedGeneratedUseCaseIds(new Set())
    } catch (applyError) {
      setError(
        applyError instanceof ApiError || applyError instanceof Error
          ? applyError.message
          : 'The generated role and selected suggestions could not be applied atomically.',
      )
    } finally {
      setSaving(false)
    }
  }

  const removeFromShortlist = (item: DiscoveryItem) => {
    void saveItem(item.templateId, {
      kind: item.kind,
      functionId: item.functionId,
      roleId: item.roleId,
      name: item.name,
      description: item.description,
      pattern: item.pattern,
      suggestedQuestion: item.suggestedQuestion,
      opportunityType: item.opportunityType,
      status: 'dismissed',
      notes: item.notes,
    })
  }

  const addCustomUseCase = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!canEdit || !selectedFunction || !selectedRole) return
    const title = customUseCaseDraft.title.trim()
    const description = customUseCaseDraft.description.trim()
    if (title.length < 2 || description.length < 2) return

    const templateId = `custom-use-case-${selectedRole.id}-${slugify(title)}`
    await saveItem(templateId, {
      kind: 'use_case',
      functionId: selectedFunction.id,
      roleId: selectedRole.id,
      name: title,
      description,
      pattern: customUseCaseDraft.pattern.trim(),
      suggestedQuestion: customUseCaseDraft.suggestedQuestion.trim(),
      opportunityType: customUseCaseDraft.type,
      status: 'selected',
      notes: '',
    })
    setCustomUseCaseDraft({
      title: '',
      description: '',
      pattern: '',
      type: 'AI + Automation',
      suggestedQuestion: '',
    })
    setCustomUseCaseOpen(false)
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
      suggestedQuestion: item.suggestedQuestion,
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

      <section className="discovery-scribe-bar" aria-label="Live workshop scribe">
        <div className="discovery-scribe-header">
          <div>
            <Sparkles size={15} />
            <strong>Live Workshop Scribe</strong>
            <small>Capture use cases and add directly to shortlist live during discovery</small>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={() => setScribeOpen((current) => !current)}
          >
            {scribeOpen ? 'Collapse scribe' : 'Open live scribe'}
          </button>
        </div>
        {scribeOpen && (
          <form className="discovery-scribe-form" onSubmit={handleScribeSubmit}>
            <div className="discovery-scribe-inputs">
              <select
                value={scribeRole}
                onChange={(event) => setScribeRole(event.target.value)}
                aria-label="Target role"
              >
                <option value="">Role: {selectedRole?.name ?? 'General / Team'}</option>
                {selectedFunction?.roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                placeholder="Use case / pain point (e.g. Supplier payment query triage)"
                value={scribeTitle}
                onChange={(event) => setScribeTitle(event.target.value)}
                required
                aria-label="Use case name"
              />
              <select
                value={scribeType}
                onChange={(event) =>
                  setScribeType(
                    isDiscoveryType(event.target.value)
                      ? event.target.value
                      : 'AI + Automation',
                  )
                }
                aria-label="Opportunity type"
              >
                <option value="AI + Automation">AI + Automation</option>
                <option value="AI">AI</option>
                <option value="Automation">Automation</option>
              </select>
              <input
                type="text"
                placeholder="Operational metric (e.g. 500 inquiries/wk; £35/hr)"
                value={scribeNotes}
                onChange={(event) => setScribeNotes(event.target.value)}
                aria-label="Operational notes"
              />
              <button
                type="submit"
                className="primary-button"
                disabled={saving || !scribeTitle.trim()}
              >
                Capture & Shortlist <ArrowRight size={14} />
              </button>
            </div>
          </form>
        )}
      </section>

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
          {availableFunctions.map((item) => (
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
          {!customFunctionOpen && (
            <button
              type="button"
              className="discovery-add-function"
              onClick={() => setCustomFunctionOpen(true)}
              disabled={loading || saving || generating}
            >
              <PlusIcon />
              <span>
                <strong>Add a function</strong>
                <small>Describe an area of work not listed above.</small>
              </span>
            </button>
          )}
          {customFunctionOpen && (
            <form
              className="discovery-custom-function"
              onSubmit={addCustomFunction}
            >
              <div className="discovery-custom-function-heading">
                <PlusIcon />
                <div>
                  <strong>Define a function</strong>
                  <small>Add an area of work to this assessment.</small>
                </div>
              </div>
              <label>
                Function name
                <input
                  value={customFunctionDraft.name}
                  onChange={(event) =>
                    setCustomFunctionDraft((current) => ({
                      ...current,
                      name: event.target.value,
                    }))
                  }
                  placeholder="e.g. Procurement"
                  minLength={2}
                  maxLength={120}
                  required
                />
              </label>
              <label>
                What happens in this function?
                <textarea
                  value={customFunctionDraft.description}
                  onChange={(event) =>
                    setCustomFunctionDraft((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  placeholder="Describe the main work, outcomes or responsibilities."
                  minLength={2}
                  maxLength={500}
                  rows={3}
                  required
                />
              </label>
              <div className="discovery-custom-function-actions">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={
                    saving ||
                    customFunctionDraft.name.trim().length < 2 ||
                    customFunctionDraft.description.trim().length < 2
                  }
                >
                  Add function <ArrowRight size={14} />
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setCustomFunctionOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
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
          {availableRoles.map((role) => {
            const roleSelected = generatedRole?.id === role.id
              ? true
              : selectedRoleItems.some(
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
                  disabled={!canEdit || loading || saving || generatedRole?.id === role.id}
                  onClick={() => generatedRole?.id === role.id ? setSelectedRoleId(role.id) : saveRole(role)}
                  aria-pressed={roleSelected}
                >
                  {roleSelected ? <Check size={13} /> : <PlusIcon />}
                  {generatedRole?.id === role.id ? 'Review role' : roleSelected ? 'Remove role' : 'Use this role'}
                </button>
              </article>
            )
          })}
          {canEdit && !customRoleOpen && (
            <button
              type="button"
              className="discovery-add-role"
              onClick={() => setCustomRoleOpen(true)}
              disabled={loading || saving || generating}
            >
              <Sparkles size={13} aria-hidden="true" />
              <span>
                <strong>Add a role not listed</strong>
                <small>Describe it and let AI draft starting points.</small>
              </span>
            </button>
          )}
          {customRoleOpen && (
            <form className="discovery-custom-role" onSubmit={generateRoleSuggestions}>
              <div className="discovery-custom-role-heading">
                <Sparkles size={14} aria-hidden="true" />
                <div>
                  <strong>Define a role</strong>
                  <small>Latitude will draft use cases for you to review.</small>
                </div>
              </div>
              <label>
                Role name
                <input
                  value={customRoleDraft.name}
                  onChange={(event) =>
                    setCustomRoleDraft((current) => ({
                      ...current,
                      name: event.target.value,
                    }))
                  }
                  placeholder="e.g. Fleet operations manager"
                  minLength={2}
                  maxLength={160}
                  required
                />
              </label>
              <label>
                What does this role do?
                <textarea
                  value={customRoleDraft.description}
                  onChange={(event) =>
                    setCustomRoleDraft((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  placeholder="Describe the main responsibilities and decisions."
                  minLength={2}
                  maxLength={1000}
                  rows={3}
                  required
                />
              </label>
              <div className="discovery-custom-role-actions">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={
                    generating ||
                    saving ||
                    customRoleDraft.name.trim().length < 2 ||
                    customRoleDraft.description.trim().length < 2
                  }
                >
                  {generating ? 'Drafting use cases...' : 'Draft use cases with AI'}{' '}
                  <ArrowRight size={14} />
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setCustomRoleOpen(false)}
                  disabled={generating || saving}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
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
          {selectedRoleWithCustomUseCases?.useCases.length ? selectedRoleWithCustomUseCases.useCases.map((useCase) => {
            const saved = items.find((item) => item.templateId === useCase.id)
            const isGeneratedDraft = generatedRole?.id === selectedRole?.id && generatedRole.useCases.some((item) => item.id === useCase.id)
            const selected = isGeneratedDraft ? selectedGeneratedUseCaseIds.has(useCase.id) : saved?.status === 'selected'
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
                  {useCase.suggestedQuestion && (
                    <small>Ask the team: {useCase.suggestedQuestion}</small>
                  )}
                </div>
                <button
                  type="button"
                  className="discovery-select-button"
                  disabled={!canEdit || loading || saving}
                  onClick={() => toggleUseCase(useCase)}
                >
                  {selected ? <Check size={13} /> : <PlusIcon />}
                  {isGeneratedDraft ? selected ? 'Selected for apply' : 'Not selected' : selected ? 'Added to shortlist' : 'Add to shortlist'}
                </button>
              </article>
            )
          }) : (
            <div className="discovery-use-case-empty">
              <strong>No starter use cases yet</strong>
              <p>
                {selectedRole?.id.startsWith('custom-')
                  ? 'Draft use cases with AI from the role panel, then review and shortlist the ones worth validating.'
                  : 'Choose a role to see the common AI and automation patterns for that work.'}
              </p>
            </div>
          )}
          {generatedRole?.id === selectedRole?.id && (
            <div className="discovery-atomic-apply">
              <strong>Generated role is not saved yet</strong>
              <small>Apply the role and selected use cases with one versioned command, or discard the draft.</small>
              <span>
                <button type="button" className="primary-button" disabled={saving || !selectedGeneratedUseCaseIds.size} onClick={() => void applyGeneratedRoleSuggestions()}>
                  {saving ? 'Applying...' : `Apply role + ${selectedGeneratedUseCaseIds.size} selected use case${selectedGeneratedUseCaseIds.size === 1 ? '' : 's'}`}
                </button>
                <button type="button" className="text-button" disabled={saving} onClick={() => { setGeneratedRole(null); setSelectedGeneratedUseCaseIds(new Set()) }}>
                  Discard generated role
                </button>
              </span>
            </div>
          )}
          {selectedRole && canEdit && !customUseCaseOpen && (
            <button
              type="button"
              className="discovery-add-use-case"
              onClick={() => setCustomUseCaseOpen(true)}
              disabled={loading || saving || generating}
            >
              <PlusIcon />
              <span>
                <strong>Add a use case</strong>
                <small>Capture an opportunity you already know about.</small>
              </span>
            </button>
          )}
          {selectedRole && canEdit && customUseCaseOpen && (
            <form className="discovery-custom-use-case" onSubmit={addCustomUseCase}>
              <div className="discovery-custom-use-case-heading">
                <Lightbulb size={14} aria-hidden="true" />
                <div>
                  <strong>Add a use case</strong>
                  <small>Describe the work opportunity in your own words.</small>
                </div>
              </div>
              <label>
                Use case name
                <input
                  value={customUseCaseDraft.title}
                  onChange={(event) =>
                    setCustomUseCaseDraft((current) => ({
                      ...current,
                      title: event.target.value,
                    }))
                  }
                  placeholder="e.g. Supplier query triage"
                  minLength={2}
                  maxLength={180}
                  required
                />
              </label>
              <label>
                What should it help with?
                <textarea
                  value={customUseCaseDraft.description}
                  onChange={(event) =>
                    setCustomUseCaseDraft((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  placeholder="Describe the work, outcome or decision it could support."
                  minLength={2}
                  maxLength={1000}
                  rows={3}
                  required
                />
              </label>
              <label>
                Approach
                <select
                  value={customUseCaseDraft.type}
                  onChange={(event) => {
                    const type = event.target.value
                    if (!isDiscoveryType(type)) return
                    setCustomUseCaseDraft((current) => ({
                      ...current,
                      type,
                    }))
                  }}
                >
                  <option value="AI">AI</option>
                  <option value="Automation">Automation</option>
                  <option value="AI + Automation">AI + Automation</option>
                </select>
              </label>
              <label>
                How might it work?
                <input
                  value={customUseCaseDraft.pattern}
                  onChange={(event) =>
                    setCustomUseCaseDraft((current) => ({
                      ...current,
                      pattern: event.target.value,
                    }))
                  }
                  placeholder="e.g. Classify requests, find answers, draft a reply"
                  maxLength={300}
                />
              </label>
              <label>
                Question to validate
                <input
                  value={customUseCaseDraft.suggestedQuestion}
                  onChange={(event) =>
                    setCustomUseCaseDraft((current) => ({
                      ...current,
                      suggestedQuestion: event.target.value,
                    }))
                  }
                  placeholder="e.g. Which requests take the most time today?"
                  maxLength={500}
                />
              </label>
              <div className="discovery-custom-use-case-actions">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={
                    saving ||
                    customUseCaseDraft.title.trim().length < 2 ||
                    customUseCaseDraft.description.trim().length < 2
                  }
                >
                  Add to shortlist <ArrowRight size={14} />
                </button>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setCustomUseCaseOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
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
          <span>Shared across this assessment · Next: validate only the assumptions that matter</span>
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
                  <small>
                    {item.kind === 'role'
                      ? 'Role starting point'
                      : `Use case · ${roleNames.get(item.roleId) ?? 'Role not specified'}`}
                  </small>
                </div>
                {canEdit && (
                  <div className="shortlist-actions">
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => beginEditing(item)}
                    >
                      <Pencil size={13} /> Adapt
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => removeFromShortlist(item)}
                      disabled={saving}
                    >
                      Remove
                    </button>
                  </div>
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

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)
}

function isDiscoveryType(value: string): value is DiscoveryType {
  return value === 'AI' || value === 'Automation' || value === 'AI + Automation'
}
