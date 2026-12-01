"use client"

import * as React from 'react'
import { CrudForm, type CrudField, type CrudFieldOption, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { createCrud, deleteCrud, fetchCrudList, updateCrud } from '@open-mercato/ui/backend/utils/crud'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { withFlash } from '@open-mercato/ui/backend/utils/flash'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { DESCRIPTION_MAX_LENGTH, NAME_MAX_LENGTH, PROJECT_STATUSES } from '../data/constants'
import { loadUserOptions } from './userLookup'
import type { ProjectListItem } from './types'

const LIST_HREF = '/backend/delivery-projects'
const API_PATH = 'delivery_projects/projects'

type Translate = ReturnType<typeof useT>

export type ProjectFormValues = {
  id?: string
  name: string
  status: string
  startDate: string
  endDate: string
  ownerUserId: string
  customerCompanyId: string
  customerPersonId: string
  description: string
  updatedAt?: string | null
}

type CustomerRow = { id?: unknown; display_name?: unknown }
type CustomersResponse = { items?: CustomerRow[] }

function customerLoader(path: 'companies' | 'people') {
  return async (query?: string): Promise<CrudFieldOption[]> => {
    const params = new URLSearchParams({ page: '1', pageSize: '20' })
    if (query && query.trim()) params.set('search', query.trim())
    const data = await readApiResultOrThrow<CustomersResponse>(`/api/customers/${path}?${params.toString()}`)
    return (data.items ?? [])
      .filter((item): item is { id: string; display_name?: unknown } => typeof item.id === 'string')
      .map((item) => ({ value: item.id, label: typeof item.display_name === 'string' && item.display_name ? item.display_name : item.id }))
  }
}

const loadCompanyOptions = customerLoader('companies')
const loadPersonOptions = customerLoader('people')

function useProjectFields(t: Translate, seeds: { company: CrudFieldOption[]; person: CrudFieldOption[] }): CrudField[] {
  return React.useMemo<CrudField[]>(() => [
    { id: 'name', label: t('delivery_projects.form.fields.name', 'Name'), type: 'text', required: true, maxLength: NAME_MAX_LENGTH },
    {
      id: 'status',
      label: t('delivery_projects.form.fields.status', 'Status'),
      type: 'select',
      options: PROJECT_STATUSES.map((status) => ({ value: status, label: t(`delivery_projects.status.${status}`, status) })),
    },
    { id: 'startDate', label: t('delivery_projects.form.fields.startDate', 'Start date'), type: 'date' },
    { id: 'endDate', label: t('delivery_projects.form.fields.endDate', 'End date'), type: 'date' },
    {
      id: 'ownerUserId',
      label: t('delivery_projects.form.fields.owner', 'Owner'),
      type: 'combobox',
      loadOptions: loadUserOptions,
      allowCustomValues: false,
      placeholder: t('delivery_projects.form.fields.userPlaceholder', 'Search users by name or email'),
    },
    {
      id: 'customerCompanyId',
      label: t('delivery_projects.form.fields.company', 'Company'),
      type: 'combobox',
      loadOptions: loadCompanyOptions,
      seedOptions: seeds.company,
      allowCustomValues: false,
    },
    {
      id: 'customerPersonId',
      label: t('delivery_projects.form.fields.person', 'Contact person'),
      type: 'combobox',
      loadOptions: loadPersonOptions,
      seedOptions: seeds.person,
      allowCustomValues: false,
    },
    {
      id: 'description',
      label: t('delivery_projects.form.fields.description', 'Description'),
      type: 'textarea',
      maxLength: DESCRIPTION_MAX_LENGTH,
      showCount: true,
    },
  ], [seeds.company, seeds.person, t])
}

function useProjectGroups(t: Translate): CrudFormGroup[] {
  return React.useMemo<CrudFormGroup[]>(() => [
    {
      id: 'project',
      title: t('delivery_projects.form.groups.project', 'Project'),
      column: 1,
      fields: ['name', 'status', 'startDate', 'endDate', 'description'],
    },
    {
      id: 'links',
      title: t('delivery_projects.form.groups.links', 'People and CRM'),
      column: 2,
      fields: ['ownerUserId', 'customerCompanyId', 'customerPersonId'],
    },
  ], [t])
}

function optional(value: string | undefined | null): string | null {
  return value && value.trim() ? value.trim() : null
}

export function toProjectPayload(values: ProjectFormValues): Record<string, unknown> {
  return {
    ...(values.id ? { id: values.id } : {}),
    name: values.name,
    status: values.status || undefined,
    startDate: optional(values.startDate),
    endDate: optional(values.endDate),
    ownerUserId: optional(values.ownerUserId),
    customerCompanyId: optional(values.customerCompanyId),
    customerPersonId: optional(values.customerPersonId),
    description: optional(values.description),
  }
}

export function ProjectCreateForm() {
  const t = useT()
  const fields = useProjectFields(t, { company: [], person: [] })
  const groups = useProjectGroups(t)
  const initialValues = React.useMemo<Partial<ProjectFormValues>>(() => ({ status: 'planned' }), [])
  return (
    <CrudForm<ProjectFormValues>
      title={t('delivery_projects.form.create.title', 'New delivery project')}
      titleHeadingLevel={1}
      backHref={LIST_HREF}
      cancelHref={LIST_HREF}
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      submitLabel={t('delivery_projects.form.create.submit', 'Create project')}
      successRedirect={withFlash(LIST_HREF, t('delivery_projects.flash.projectCreated', 'Project created'), 'success')}
      onSubmit={async (values) => {
        await createCrud(API_PATH, toProjectPayload(values))
      }}
    />
  )
}

export function ProjectEditForm({ id }: { id: string }) {
  const t = useT()
  const [initial, setInitial] = React.useState<ProjectFormValues | null>(null)
  const [seeds, setSeeds] = React.useState<{ company: CrudFieldOption[]; person: CrudFieldOption[] }>({ company: [], person: [] })
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [notFound, setNotFound] = React.useState(false)
  const fields = useProjectFields(t, seeds)
  const groups = useProjectGroups(t)
  const detailHref = `${LIST_HREF}/${id}`
  const tRef = React.useRef(t)
  tRef.current = t

  React.useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError(null)
      setNotFound(false)
      try {
        const data = await fetchCrudList<ProjectListItem>(API_PATH, { ids: id, pageSize: 1 })
        const item = data?.items?.[0]
        if (!item) {
          if (!cancelled) setNotFound(true)
          return
        }
        if (cancelled) return
        setSeeds({
          company: item.customerCompanyId ? [{ value: item.customerCompanyId, label: item.customerCompanyName ?? item.customerCompanyId }] : [],
          person: item.customerPersonId ? [{ value: item.customerPersonId, label: item.customerPersonName ?? item.customerPersonId }] : [],
        })
        setInitial({
          id: item.id,
          name: item.name,
          status: item.status,
          startDate: item.startDate ?? '',
          endDate: item.endDate ?? '',
          ownerUserId: item.ownerUserId ?? '',
          customerCompanyId: item.customerCompanyId ?? '',
          customerPersonId: item.customerPersonId ?? '',
          description: item.description ?? '',
          updatedAt: item.updatedAt,
        })
      } catch (err) {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : tRef.current('delivery_projects.errors.loadFailed', 'Failed to load project'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [id])

  if (loading) return <LoadingMessage label={t('delivery_projects.detail.loading', 'Loading project…')} />
  if (notFound) {
    return (
      <RecordNotFoundState
        label={t('delivery_projects.errors.projectNotFound', 'Project not found')}
        backHref={LIST_HREF}
        backLabel={t('delivery_projects.detail.back', 'Back to projects')}
      />
    )
  }
  if (error || !initial) return <ErrorMessage label={error ?? t('delivery_projects.errors.loadFailed', 'Failed to load project')} />

  return (
    <CrudForm<ProjectFormValues>
      title={t('delivery_projects.form.edit.title', 'Edit {name}', { name: initial.name })}
      titleHeadingLevel={1}
      backHref={detailHref}
      cancelHref={detailHref}
      fields={fields}
      groups={groups}
      initialValues={initial}
      submitLabel={t('delivery_projects.form.edit.submit', 'Save changes')}
      successRedirect={withFlash(detailHref, t('delivery_projects.flash.projectSaved', 'Project saved'), 'success')}
      onSubmit={async (values) => {
        await updateCrud(API_PATH, toProjectPayload({ ...values, id }))
      }}
      onDelete={async () => {
        await deleteCrud(API_PATH, id)
      }}
      deleteRedirect={withFlash(LIST_HREF, t('delivery_projects.flash.projectDeleted', 'Project deleted'), 'success')}
    />
  )
}
