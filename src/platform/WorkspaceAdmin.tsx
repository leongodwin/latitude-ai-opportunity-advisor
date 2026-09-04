import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  Building2,
  Check,
  CircleAlert,
  Cloud,
  Gauge,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  Target,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { ApiError, apiRequest } from '../lib/api'
import type { KnowledgeItem, MembershipRole, OrganisationProfile } from './types'

interface Member {
  id: string
  email: string
  displayName: string
  role: MembershipRole
  joinedAt: string
}

interface Invitation {
  id: string
  email: string
  role: Exclude<MembershipRole, 'owner'>
  expiresAt: string
  createdAt: string
  invitedBy: string
}

interface Integration {
  provider: 'openrouter'
  label: string
  available: boolean
  enabled: boolean
  status: 'active' | 'disabled' | 'error'
  model: string | null
  fallbackModels: string[]
  lastCheckedAt: string | null
  lastError: string | null
}

interface WorkflowSettingsState {
  settings: {
    enabled: boolean
    localWorkflowPilotEnabled: boolean
    retentionDays: number
  }
  consent: {
    granted: boolean
  }
}

type ProfileDraft = OrganisationProfile & {
  name: string
  industry: string
  employeeCount: string
}

interface WorkspaceAdminProps {
  organisationId: string
  organisationName: string
  role: MembershipRole
  currentUserId: string
  onNotify: (message: string) => void
  initialTab?: AdminTab
}

export type AdminTab = 'profile' | 'knowledge' | 'access' | 'integrations' | 'workflow'
type KnowledgeDraft = {
  id?: string
  parentId: string
  kind: KnowledgeItem['kind']
  name: string
  description: string
  sortOrder: number
  expectedVersion?: number
}

const emptyDraft: KnowledgeDraft = {
  parentId: '',
  kind: 'function',
  name: '',
  description: '',
  sortOrder: 0,
}

const emptyProfile: ProfileDraft = {
  name: '',
  industry: '',
  employeeCount: '',
  profileSummary: '',
  operatingModel: '',
  primaryLocation: '',
  annualRevenueBand: '',
  technologyLandscape: '',
  strategicPriorities: [],
  businessConstraints: [],
  microsoftContext: {},
  aiMaturity: null,
  dataMaturity: null,
  automationMaturity: null,
  governanceMaturity: null,
  maturityNotes: '',
  profileVersion: 1,
  profileUpdatedBy: null,
}

const roles: MembershipRole[] = [
  'owner',
  'admin',
  'consultant',
  'participant',
  'viewer',
]

const roleCapabilities: Array<{
  capability: string
  roles: MembershipRole[]
}> = [
  { capability: 'Manage organisation access', roles: ['owner', 'admin'] },
  { capability: 'Edit methodology knowledge', roles: ['owner', 'admin', 'consultant'] },
  { capability: 'Create and update assessments', roles: ['owner', 'admin', 'consultant'] },
  { capability: 'Contribute evidence and decisions', roles: ['owner', 'admin', 'consultant', 'participant'] },
  { capability: 'Read shared records and reports', roles },
]

export function WorkspaceAdmin({
  organisationId,
  organisationName,
  role,
  currentUserId,
  onNotify,
  initialTab = 'knowledge',
}: WorkspaceAdminProps) {
  const [tab, setTab] = useState<AdminTab>(initialTab)
  const [knowledge, setKnowledge] = useState<KnowledgeItem[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [integrations, setIntegrations] = useState<Integration[]>([])
  const [workflowSettings, setWorkflowSettings] = useState<WorkflowSettingsState>({
    settings: { enabled: false, localWorkflowPilotEnabled: false, retentionDays: 30 },
    consent: { granted: false },
  })
  const [workflowSettingsAvailable, setWorkflowSettingsAvailable] = useState(true)
  const [profile, setProfile] = useState<ProfileDraft>(emptyProfile)
  const [draft, setDraft] = useState<KnowledgeDraft | null>(null)
  const [query, setQuery] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [inviteRole, setInviteRole] =
    useState<Exclude<MembershipRole, 'owner'>>('participant')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canAdmin = role === 'owner' || role === 'admin'
  const canEditKnowledge = canAdmin || role === 'consultant'

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [knowledgeResult, memberResult, integrationResult, invitationResult, profileResult, workflowResult] =
        await Promise.all([
          apiRequest<{ items: KnowledgeItem[] }>(
            `/api/organisations/${organisationId}/knowledge`,
          ),
          apiRequest<{ members: Member[] }>(
            `/api/organisations/${organisationId}/members`,
          ),
          apiRequest<{ integrations: Integration[] }>(
            `/api/organisations/${organisationId}/integrations`,
          ),
          canAdmin
            ? apiRequest<{ invitations: Invitation[] }>(
                `/api/organisations/${organisationId}/invitations`,
              )
            : Promise.resolve({ invitations: [] }),
          apiRequest<{
            profile: OrganisationProfile & {
              name: string
              industry: string | null
              employeeCount: number | null
              version: number
            }
          }>(`/api/organisations/${organisationId}/profile`),
          apiRequest<WorkflowSettingsState>(
            `/api/organisations/${organisationId}/telemetry/settings`,
          ).catch(() => null),
        ])
      setKnowledge(knowledgeResult.items)
      setMembers(memberResult.members)
      setIntegrations(integrationResult.integrations)
      setInvitations(invitationResult.invitations)
      setProfile({
        ...emptyProfile,
        ...profileResult.profile,
        industry: profileResult.profile.industry ?? '',
        employeeCount:
          profileResult.profile.employeeCount === null
            ? ''
            : String(profileResult.profile.employeeCount),
        profileVersion:
          profileResult.profile.profileVersion ?? profileResult.profile.version,
      })
      if (workflowResult) {
        setWorkflowSettings(workflowResult)
        setWorkflowSettingsAvailable(true)
      } else {
        setWorkflowSettingsAvailable(false)
      }
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : 'Workspace setup could not be loaded',
      )
    } finally {
      setLoading(false)
    }
  }, [canAdmin, organisationId])

  const saveProfile = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const result = await apiRequest<{
        profile: OrganisationProfile & {
          name: string
          industry: string | null
          employeeCount: number | null
          version: number
        }
      }>(`/api/organisations/${organisationId}/profile`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: profile.name,
          industry: profile.industry || null,
          employeeCount: profile.employeeCount ? Number(profile.employeeCount) : null,
          profileSummary: profile.profileSummary,
          operatingModel: profile.operatingModel,
          primaryLocation: profile.primaryLocation,
          annualRevenueBand: profile.annualRevenueBand,
          technologyLandscape: profile.technologyLandscape,
          strategicPriorities: profile.strategicPriorities,
          businessConstraints: profile.businessConstraints,
          aiMaturity: profile.aiMaturity,
          dataMaturity: profile.dataMaturity,
          automationMaturity: profile.automationMaturity,
          governanceMaturity: profile.governanceMaturity,
          maturityNotes: profile.maturityNotes,
          expectedVersion: profile.profileVersion,
        }),
      })
      setProfile((current) => ({
        ...current,
        ...result.profile,
        industry: result.profile.industry ?? '',
        employeeCount:
          result.profile.employeeCount === null
            ? ''
            : String(result.profile.employeeCount),
        profileVersion: result.profile.profileVersion ?? result.profile.version,
      }))
      onNotify('Organisation profile saved')
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'The organisation profile could not be saved',
      )
    } finally {
      setSaving(false)
    }
  }

  const updateProfileList = (
    key: 'strategicPriorities' | 'businessConstraints',
    value: string,
  ) => {
    setProfile((current) => ({
      ...current,
      [key]: value
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean),
    }))
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timer)
  }, [load])

  const parentOptions = useMemo(
    () => knowledge.filter((item) => item.id !== draft?.id),
    [draft?.id, knowledge],
  )
  const filteredKnowledge = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return needle
      ? knowledge.filter((item) =>
          `${item.name} ${item.description} ${item.kind}`
            .toLowerCase()
            .includes(needle),
        )
      : knowledge
  }, [knowledge, query])
  const itemName = useMemo(
    () => new Map(knowledge.map((item) => [item.id, item.name])),
    [knowledge],
  )

  const saveKnowledge = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!draft) return
    setSaving(true)
    setError(null)
    try {
      const body = {
        parentId: draft.parentId || null,
        kind: draft.kind,
        name: draft.name,
        description: draft.description,
        sortOrder: draft.sortOrder,
        ...(draft.expectedVersion
          ? { expectedVersion: draft.expectedVersion }
          : {}),
      }
      const result = await apiRequest<{ item: KnowledgeItem }>(
        draft.id
          ? `/api/organisations/${organisationId}/knowledge/${draft.id}`
          : `/api/organisations/${organisationId}/knowledge`,
        {
          method: draft.id ? 'PATCH' : 'POST',
          body: JSON.stringify(body),
        },
      )
      setKnowledge((current) =>
        draft.id
          ? current.map((item) => item.id === result.item.id ? result.item : item)
          : [...current, result.item],
      )
      setDraft(null)
      onNotify(draft.id ? 'Knowledge item updated' : 'Knowledge item created')
    } catch (saveError) {
      setError(
        saveError instanceof ApiError
          ? saveError.message
          : 'The knowledge item could not be saved',
      )
    } finally {
      setSaving(false)
    }
  }

  const archiveKnowledge = async (item: KnowledgeItem) => {
    if (!window.confirm(`Archive “${item.name}” and its child items?`)) return
    try {
      await apiRequest(
        `/api/organisations/${organisationId}/knowledge/${item.id}`,
        { method: 'DELETE' },
      )
      setKnowledge((current) =>
        current.filter(
          (candidate) =>
            candidate.id !== item.id && candidate.parentId !== item.id,
        ),
      )
      setDraft(null)
      onNotify('Knowledge item archived')
    } catch (archiveError) {
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : 'The knowledge item could not be archived',
      )
    }
  }

  const inviteMember = async (event: React.FormEvent) => {
    event.preventDefault()
    setSaving(true)
    try {
      const result = await apiRequest<{
        invitation: Invitation & { url: string }
      }>(`/api/organisations/${organisationId}/invitations`, {
        method: 'POST',
        body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
      })
      setInvitations((current) => [result.invitation, ...current])
      setInviteEmail('')
      try {
        await navigator.clipboard.writeText(result.invitation.url)
        onNotify('Invitation created and link copied')
      } catch {
        onNotify('Invitation created')
      }
    } catch (inviteError) {
      setError(
        inviteError instanceof Error
          ? inviteError.message
          : 'The invitation could not be created',
      )
    } finally {
      setSaving(false)
    }
  }

  const changeRole = async (member: Member, nextRole: MembershipRole) => {
    try {
      await apiRequest(
        `/api/organisations/${organisationId}/members/${member.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role: nextRole }),
        },
      )
      setMembers((current) =>
        current.map((candidate) =>
          candidate.id === member.id
            ? { ...candidate, role: nextRole }
            : candidate,
        ),
      )
      onNotify(`${member.displayName} is now ${nextRole}`)
    } catch (roleError) {
      setError(
        roleError instanceof Error
          ? roleError.message
          : 'The membership role could not be changed',
      )
    }
  }

  const removeMember = async (member: Member) => {
    if (!window.confirm(`Remove ${member.displayName} from ${organisationName}?`)) {
      return
    }
    try {
      await apiRequest(
        `/api/organisations/${organisationId}/members/${member.id}`,
        { method: 'DELETE' },
      )
      setMembers((current) =>
        current.filter((candidate) => candidate.id !== member.id),
      )
      onNotify('Member removed')
    } catch (removeError) {
      setError(
        removeError instanceof Error
          ? removeError.message
          : 'The member could not be removed',
      )
    }
  }

  const toggleIntegration = async (integration: Integration) => {
    setSaving(true)
    try {
      await apiRequest(
        `/api/organisations/${organisationId}/integrations/openrouter`,
        {
          method: 'PUT',
          body: JSON.stringify({ enabled: !integration.enabled }),
        },
      )
      setIntegrations((current) =>
        current.map((candidate) =>
          candidate.provider === integration.provider
            ? {
                ...candidate,
                enabled: !integration.enabled,
                status: !integration.enabled ? 'active' : 'disabled',
              }
            : candidate,
        ),
      )
      onNotify(
        !integration.enabled
          ? 'OpenRouter enabled for this workspace'
          : 'OpenRouter disabled for this workspace',
      )
    } catch (integrationError) {
      setError(
        integrationError instanceof Error
          ? integrationError.message
          : 'The integration could not be changed',
      )
    } finally {
      setSaving(false)
    }
  }

  const toggleWorkflowPilot = async () => {
    if (!canAdmin) return
    setSaving(true)
    setError(null)
    try {
      const nextEnabled = !workflowSettings.settings.localWorkflowPilotEnabled
      const result = await apiRequest<WorkflowSettingsState>(
        `/api/organisations/${organisationId}/telemetry/settings`,
        {
          method: 'PATCH',
          body: JSON.stringify({ localWorkflowPilotEnabled: nextEnabled }),
        },
      )
      setWorkflowSettings(result)
      setWorkflowSettingsAvailable(true)
      onNotify(nextEnabled ? 'Workflow pilot enabled for this organisation' : 'Workflow pilot disabled for this organisation')
    } catch (workflowError) {
      setWorkflowSettingsAvailable(false)
      setError(
        workflowError instanceof Error
          ? workflowError.message
          : 'Workflow pilot settings could not be changed',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="page admin-page">
      <div className="page-heading admin-heading">
        <div>
          <h1>Workspace setup</h1>
          <div className="heading-meta">
            <p>{organisationName} · {role} access</p>
            <span className="production-data-mark">Shared production records</span>
          </div>
        </div>
        <button className="secondary-button" onClick={() => void load()}>
          Refresh workspace
        </button>
      </div>

      <nav className="admin-tabs" aria-label="Workspace setup">
        <button
          className={tab === 'profile' ? 'active' : ''}
          onClick={() => setTab('profile')}
        >
          <Building2 size={16} /> Profile
          <span><Gauge size={12} /></span>
        </button>
        <button
          className={tab === 'knowledge' ? 'active' : ''}
          onClick={() => setTab('knowledge')}
        >
          <BookOpen size={16} /> Knowledge
          <span>{knowledge.length}</span>
        </button>
        <button
          className={tab === 'access' ? 'active' : ''}
          onClick={() => setTab('access')}
        >
          <ShieldCheck size={16} /> Access
          <span>{members.length}</span>
        </button>
        <button
          className={tab === 'integrations' ? 'active' : ''}
          onClick={() => setTab('integrations')}
        >
          <Cloud size={16} /> Integrations
          <span>{integrations.filter((item) => item.enabled).length}</span>
        </button>
        <button
          className={tab === 'workflow' ? 'active' : ''}
          onClick={() => setTab('workflow')}
        >
          <Gauge size={16} /> Workflow pilot
          <span>{workflowSettings.settings.localWorkflowPilotEnabled ? 'On' : 'Off'}</span>
        </button>
      </nav>

      {error && (
        <div className="admin-error" role="alert">
          <CircleAlert size={15} /> {error}
          <button onClick={() => setError(null)} aria-label="Dismiss error">
            <X size={14} />
          </button>
        </div>
      )}

      {loading ? (
        <div className="admin-loading" role="status">
          Surveying workspace records…
        </div>
      ) : tab === 'profile' ? (
        <form className="organisation-profile-workspace" onSubmit={saveProfile}>
          <div className="admin-guidance">
            <strong>Give the assessment a useful starting context</strong>
            <p>
              This profile is not a prerequisite. It helps Latitude tailor discovery,
              solution mapping and value questions to how your organisation actually works.
            </p>
            <small>Keep uncertain details blank or mark them as assumptions in the assessment.</small>
          </div>
          <div className="organisation-profile-grid">
            <section className="profile-card">
              <header>
                <div><Building2 size={16} /><h2>Organisation context</h2></div>
                <small>Shared with authorised assessment participants</small>
              </header>
              <label>
                Organisation name
                <input value={profile.name} disabled={!canEditKnowledge} onChange={(event) => setProfile({ ...profile, name: event.target.value })} />
              </label>
              <label>
                Industry
                <input value={profile.industry} disabled={!canEditKnowledge} onChange={(event) => setProfile({ ...profile, industry: event.target.value })} placeholder="e.g. professional services" />
              </label>
              <label>
                Employees
                <input type="number" min="1" value={profile.employeeCount} disabled={!canEditKnowledge} onChange={(event) => setProfile({ ...profile, employeeCount: event.target.value })} placeholder="Optional" />
              </label>
              <label>
                What does the organisation do?
                <textarea rows={5} value={profile.profileSummary} disabled={!canEditKnowledge} onChange={(event) => setProfile({ ...profile, profileSummary: event.target.value })} placeholder="Describe the organisation, customers and outcomes in plain language." />
              </label>
              <label>
                Operating model
                <textarea rows={5} value={profile.operatingModel} disabled={!canEditKnowledge} onChange={(event) => setProfile({ ...profile, operatingModel: event.target.value })} placeholder="How work is organised across teams, locations or service lines." />
              </label>
              <div className="profile-form-grid">
                <label>
                  Primary location
                  <input value={profile.primaryLocation} disabled={!canEditKnowledge} onChange={(event) => setProfile({ ...profile, primaryLocation: event.target.value })} />
                </label>
                <label>
                  Revenue band
                  <input value={profile.annualRevenueBand} disabled={!canEditKnowledge} onChange={(event) => setProfile({ ...profile, annualRevenueBand: event.target.value })} placeholder="Optional" />
                </label>
              </div>
            </section>
            <section className="profile-card">
              <header>
                <div><Target size={16} /><h2>Priorities and constraints</h2></div>
                <small>One item per line</small>
              </header>
              <label>
                Strategic priorities
                <textarea rows={6} disabled={!canEditKnowledge} value={profile.strategicPriorities.join('\n')} onChange={(event) => updateProfileList('strategicPriorities', event.target.value)} placeholder="Reduce service response time&#10;Improve frontline consistency" />
              </label>
              <label>
                Business constraints
                <textarea rows={6} disabled={!canEditKnowledge} value={profile.businessConstraints.join('\n')} onChange={(event) => updateProfileList('businessConstraints', event.target.value)} placeholder="Limited change capacity&#10;Regulatory review required" />
              </label>
              <label>
                Technology landscape
                <textarea rows={7} disabled={!canEditKnowledge} value={profile.technologyLandscape} onChange={(event) => setProfile({ ...profile, technologyLandscape: event.target.value })} placeholder="Existing Microsoft 365, line-of-business systems, data platforms and known constraints." />
              </label>
              <label>
                Microsoft context
                <textarea rows={4} disabled={!canEditKnowledge} value={String(profile.microsoftContext.summary ?? '')} onChange={(event) => setProfile({ ...profile, microsoftContext: { ...profile.microsoftContext, summary: event.target.value } })} placeholder="Existing licensing, preferred services or architecture guardrails." />
              </label>
            </section>
            <section className="profile-card profile-maturity-card">
              <header>
                <div><Gauge size={16} /><h2>Maturity snapshot</h2></div>
                <small>Use half-point ratings when helpful</small>
              </header>
              <p className="profile-help">These are directional signals, not a scorecard. They help order discovery questions and identify readiness gaps.</p>
              <div className="profile-maturity-grid">
                {([
                  ['aiMaturity', 'AI literacy and adoption'],
                  ['dataMaturity', 'Data quality and access'],
                  ['automationMaturity', 'Automation foundations'],
                  ['governanceMaturity', 'Responsible AI and controls'],
                ] as const).map(([key, label]) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      min="1"
                      max="5"
                      step="0.5"
                      disabled={!canEditKnowledge}
                      value={profile[key] ?? ''}
                      onChange={(event) => setProfile({ ...profile, [key]: event.target.value ? Number(event.target.value) : null })}
                    />
                  </label>
                ))}
              </div>
              <label>
                Maturity notes
                <textarea rows={5} disabled={!canEditKnowledge} value={profile.maturityNotes} onChange={(event) => setProfile({ ...profile, maturityNotes: event.target.value })} placeholder="What is known, what is uncertain, and what should be validated?" />
              </label>
              <div className="profile-footer">
                <small>Profile version {profile.profileVersion}</small>
                {canEditKnowledge && <button className="primary-button" disabled={saving}>{saving ? 'Saving…' : 'Save organisation profile'} <ArrowRight size={15} /></button>}
              </div>
            </section>
          </div>
        </form>
      ) : tab === 'knowledge' ? (
        <>
        <div className="admin-guidance">
          <strong>Improve the context behind your suggestions</strong>
          <p>
            This is your organisation's reusable operating model: functions,
            roles, processes and activities. You can refine it over time, but
            you do not need to complete it before starting. Guided discovery
            already provides starter roles and use cases in every assessment.
          </p>
          <small>
            Owners, Admins and Consultants can maintain this structure. Starter
            suggestions are prompts, not facts about your organisation.
          </small>
        </div>
        <div className="knowledge-workspace">
          <section className="knowledge-ledger">
            <header>
              <div>
                <h2>Organisation knowledge</h2>
                <p>Edit the structure used to tailor future discovery suggestions</p>
              </div>
              {canEditKnowledge && (
                <button
                  className="primary-button"
                  onClick={() => setDraft({ ...emptyDraft })}
                >
                  <Plus size={15} /> Add knowledge
                </button>
              )}
            </header>
            <label className="knowledge-search">
              <Search size={15} />
              <input
                aria-label="Search methodology knowledge"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search the operating model"
              />
            </label>
            <div className="knowledge-table" role="list">
              {filteredKnowledge.map((item) => (
                <button
                  key={item.id}
                  role="listitem"
                  onClick={() =>
                    canEditKnowledge &&
                    setDraft({
                      id: item.id,
                      parentId: item.parentId ?? '',
                      kind: item.kind,
                      name: item.name,
                      description: item.description,
                      sortOrder: item.sortOrder,
                      expectedVersion: item.version,
                    })
                  }
                >
                  <span className={`knowledge-kind ${item.kind}`}>
                    {item.kind}
                  </span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>
                      {item.parentId
                        ? `Within ${itemName.get(item.parentId) ?? 'parent item'}`
                        : 'Top-level operating function'}
                    </small>
                  </span>
                  <span>{item.description || 'No description recorded'}</span>
                  <em>v{item.version}</em>
                </button>
              ))}
            </div>
          </section>

          <aside className={`knowledge-editor ${draft ? 'is-open' : ''}`}>
            {draft ? (
              <form onSubmit={saveKnowledge}>
                <header>
                  <div>
                    <h2>{draft.id ? 'Edit knowledge' : 'New knowledge'}</h2>
                    <p>Changes are versioned and attributed.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDraft(null)}
                    aria-label="Close editor"
                  >
                    <X size={16} />
                  </button>
                </header>
                <label>
                  Knowledge type
                  <select
                    value={draft.kind}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        kind: event.target.value as KnowledgeItem['kind'],
                      })
                    }
                  >
                    <option value="function">Function</option>
                    <option value="role">Role</option>
                    <option value="process">Process</option>
                    <option value="activity">Activity</option>
                  </select>
                  <small className="field-help">
                    Function = broad area; role = responsibility; process =
                    outcome-producing work; activity = one task.
                  </small>
                </label>
                <label>
                  Parent item
                  <select
                    value={draft.parentId}
                    onChange={(event) =>
                      setDraft({ ...draft, parentId: event.target.value })
                    }
                  >
                    <option value="">Top level</option>
                    {parentOptions.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.kind} · {item.name}
                      </option>
                    ))}
                  </select>
                  <small className="field-help">
                    Roles and processes sit under a function. Activities sit
                    under a process.
                  </small>
                </label>
                <label>
                  Name
                  <input
                    value={draft.name}
                    onChange={(event) =>
                      setDraft({ ...draft, name: event.target.value })
                    }
                    minLength={2}
                    maxLength={160}
                    required
                  />
                </label>
                <label>
                  Operating description
                  <textarea
                    value={draft.description}
                    onChange={(event) =>
                      setDraft({ ...draft, description: event.target.value })
                    }
                    maxLength={2000}
                    rows={6}
                  />
                  <small className="field-help">
                    Describe the work in plain business language, including
                    its purpose or current state.
                  </small>
                </label>
                <label>
                  Survey order
                  <input
                    type="number"
                    value={draft.sortOrder}
                    onChange={(event) =>
                      setDraft({
                        ...draft,
                        sortOrder: Number(event.target.value),
                      })
                    }
                    min={-10000}
                    max={10000}
                  />
                </label>
                <button
                  className="primary-button"
                  type="submit"
                  disabled={saving}
                >
                  {saving ? 'Saving…' : 'Save knowledge'}
                  <ArrowRight size={15} />
                </button>
                {draft.id && (
                  <button
                    className="danger-button"
                    type="button"
                    onClick={() => {
                      const item = knowledge.find(
                        (candidate) => candidate.id === draft.id,
                      )
                      if (item) void archiveKnowledge(item)
                    }}
                  >
                    <Trash2 size={14} /> Archive item
                  </button>
                )}
              </form>
            ) : (
              <div className="editor-empty">
                <BookOpen size={20} />
                <strong>Select a knowledge item</strong>
                <p>
                  {canEditKnowledge
                    ? 'Inspect its place in the operating model and edit its description.'
                    : 'Inspect its place in the operating model. Your role has read-only access.'}
                </p>
              </div>
            )}
          </aside>
        </div>
        </>
      ) : tab === 'access' ? (
        <>
        <div className="admin-guidance">
          <strong>Give each person the access they need</strong>
          <p>
            Invite colleagues to the workspace, then use roles to control who
            can edit knowledge, contribute evidence, manage access and approve
            reports.
          </p>
          <small>Access applies across the organisation, not just one assessment.</small>
        </div>
        <div className="access-workspace">
          <section className="member-ledger">
            <header>
              <div>
                <h2>People and roles</h2>
                <p>Control what each person can see and change.</p>
              </div>
              <span>
                <Users size={15} /> {members.length}{' '}
                {members.length === 1 ? 'member' : 'members'}
              </span>
            </header>
            {members.map((member) => (
              <div className="member-row" key={member.id}>
                <span className="member-avatar">
                  {member.displayName
                    .split(/\s+/)
                    .map((part) => part[0])
                    .join('')
                    .slice(0, 2)}
                </span>
                <span>
                  <strong>{member.displayName}</strong>
                  <small>{member.email}</small>
                </span>
                <select
                  aria-label={`Role for ${member.displayName}`}
                  value={member.role}
                  disabled={
                    !canAdmin ||
                    (role === 'admin' && member.role === 'owner')
                  }
                  onChange={(event) =>
                    void changeRole(
                      member,
                      event.target.value as MembershipRole,
                    )
                  }
                >
                  {roles
                    .filter(
                      (memberRole) =>
                        role === 'owner' || memberRole !== 'owner',
                    )
                    .map((memberRole) => (
                    <option key={memberRole} value={memberRole}>
                      {memberRole}
                    </option>
                  ))}
                </select>
                {canAdmin &&
                  member.id !== currentUserId &&
                  (role === 'owner' || member.role !== 'owner') && (
                  <button
                    onClick={() => void removeMember(member)}
                    aria-label={`Remove ${member.displayName}`}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </section>

          <aside className="permission-rail">
            <h2>Who can do what</h2>
            <p className="rail-help">Teal markers show which roles can perform each action.</p>
            <p className="rail-legend">O Owner · A Admin · C Consultant · P Participant · V Viewer</p>
            {roleCapabilities.map((row) => (
              <div key={row.capability}>
                <strong>{row.capability}</strong>
                <span>
                  {roles.map((candidate) => (
                    <i
                      key={candidate}
                      className={row.roles.includes(candidate) ? 'allowed' : ''}
                      title={`${candidate}: ${
                        row.roles.includes(candidate) ? 'allowed' : 'not allowed'
                      }`}
                    >
                      {candidate.slice(0, 1).toUpperCase()}
                    </i>
                  ))}
                </span>
              </div>
            ))}
          </aside>

          {canAdmin && (
            <section className="invitation-register">
              <header>
                <div>
                  <h2>Invite a team member</h2>
                  <p>Choose a starting role. The link expires after seven days and is bound to one email.</p>
                </div>
              </header>
              <form onSubmit={inviteMember}>
                <label>
                  Work email
                  <input
                    type="email"
                    value={inviteEmail}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    placeholder="person@organisation.com"
                    required
                  />
                </label>
                <label>
                  Starting role
                  <select
                    value={inviteRole}
                    onChange={(event) =>
                      setInviteRole(
                        event.target.value as Exclude<MembershipRole, 'owner'>,
                      )
                    }
                  >
                    <option value="admin">Admin</option>
                    <option value="consultant">Consultant</option>
                    <option value="participant">Participant</option>
                    <option value="viewer">Viewer</option>
                  </select>
                </label>
                <button className="primary-button" disabled={saving}>
                  Create invitation <Link2 size={15} />
                </button>
              </form>
              <div className="pending-invitations">
                {invitations.length ? invitations.map((invitation) => (
                  <div key={invitation.id}>
                    <span>
                      <strong>{invitation.email}</strong>
                      <small>
                        {invitation.role} · invited by {invitation.invitedBy}
                      </small>
                    </span>
                    <em>
                      Expires {new Date(invitation.expiresAt).toLocaleDateString()}
                    </em>
                  </div>
                )) : <p>No pending invitations.</p>}
              </div>
            </section>
          )}
        </div>
        </>
      ) : tab === 'workflow' ? (
        <div className="integration-workspace workflow-admin-panel">
          <section className="integration-row">
            <span className="integration-glyph">
              <Gauge size={20} />
            </span>
            <div>
              <span className="integration-title">
                <strong>Controlled Latitude workflow pilot</strong>
                <i className={workflowSettings.settings.localWorkflowPilotEnabled ? 'connected' : ''}>
                  {workflowSettings.settings.localWorkflowPilotEnabled ? 'Enabled' : 'Off by default'}
                </i>
              </span>
              <p>
                Enables the reviewed accelerator workbench for this organisation. It is separate from telemetry collection and user consent.
              </p>
              <dl>
                <div><dt>Workflow pilot</dt><dd>{workflowSettings.settings.localWorkflowPilotEnabled ? 'Enabled for this organisation' : 'Disabled until an owner/admin opts in'}</dd></div>
                <div><dt>Telemetry collection</dt><dd>{workflowSettings.settings.enabled ? 'Organisation enabled' : 'Disabled'}</dd></div>
                <div><dt>Your telemetry consent</dt><dd>{workflowSettings.consent.granted ? 'Granted' : 'Not granted'}</dd></div>
                <div><dt>Settings endpoint</dt><dd>{workflowSettingsAvailable ? 'Available' : 'Not mounted yet'}</dd></div>
              </dl>
            </div>
            {canAdmin && (
              <button
                className={workflowSettings.settings.localWorkflowPilotEnabled ? 'secondary-button' : 'primary-button'}
                disabled={saving || !workflowSettingsAvailable}
                onClick={() => void toggleWorkflowPilot()}
              >
                {workflowSettings.settings.localWorkflowPilotEnabled ? 'Disable workflow pilot' : 'Enable workflow pilot'}
              </button>
            )}
          </section>
          <div className="integration-boundary">
            <ShieldCheck size={16} />
            <p>
              <strong>Safe rollout boundary</strong>
              The pilot flag is organisation-controlled and defaults off. Analytics consent does not enable workflow features, and workflow opt-in does not collect telemetry.
            </p>
          </div>
        </div>
      ) : (
        <>
        <div className="admin-guidance">
          <strong>Turn on the services your workspace uses</strong>
          <p>
            Integrations provide the advisor and report features. They are
            optional, controlled by your workspace, and use server-side
            credentials that never appear in the browser.
          </p>
          <small>Only Owners and Admins can change these settings.</small>
        </div>
        <div className="integration-workspace">
          <header>
            <div>
              <h2>AI and report services</h2>
              <p>
                Enable a service when your team is ready to use evidence-backed
                advice or report drafting.
              </p>
            </div>
          </header>
          {integrations.map((integration) => (
            <section className="integration-row" key={integration.provider}>
              <span className="integration-glyph">
                <Cloud size={20} />
              </span>
              <div>
                <span className="integration-title">
                  <strong>{integration.label}</strong>
                  <i className={integration.enabled ? 'connected' : ''}>
                    {integration.enabled ? 'Enabled' : 'Disabled'}
                  </i>
                </span>
                <p>
                  Evidence-grounded advisor and report synthesis through
                  organisation-controlled model access.
                </p>
                <dl>
                  <div><dt>Primary model</dt><dd>{integration.model ?? 'Not configured'}</dd></div>
                  <div>
                    <dt>Fallback route</dt>
                    <dd>
                      {integration.fallbackModels.length
                        ? integration.fallbackModels.join(' → ')
                        : 'No fallback configured'}
                    </dd>
                  </div>
                  <div>
                    <dt>Runtime secret</dt>
                    <dd>
                      {integration.available ? (
                        <><Check size={12} /> Present and redacted</>
                      ) : (
                        'Missing from server'
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
              {canAdmin && (
                <button
                  className={integration.enabled ? 'secondary-button' : 'primary-button'}
                  disabled={saving || (!integration.available && !integration.enabled)}
                  onClick={() => void toggleIntegration(integration)}
                >
                  {integration.enabled ? 'Disable for workspace' : 'Enable for workspace'}
                </button>
              )}
            </section>
          ))}
          <div className="integration-boundary">
            <ShieldCheck size={16} />
            <p>
              <strong>Secret boundary</strong>
              API keys never enter the browser or PostgreSQL. Requests are
              authenticated, rate-limited, tenant-scoped and written to the audit trace.
            </p>
          </div>
        </div>
        </>
      )}
    </div>
  )
}
