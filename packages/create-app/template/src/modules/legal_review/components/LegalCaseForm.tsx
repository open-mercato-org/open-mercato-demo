"use client"

import * as React from 'react'
import { CrudForm, type CrudField, type CrudFieldOption, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { ErrorMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { createCrud, deleteCrud, fetchCrudList, updateCrud } from '@open-mercato/ui/backend/utils/crud'
import { withFlash } from '@open-mercato/ui/backend/utils/flash'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import {
  LEGAL_CASE_STATUSES,
  LEGAL_PRACTICE_AREAS,
  type LegalCaseItem,
} from '../data/validators'
import { buildDefaultCaseReference } from '../lib/caseItems'
import {
  LEGAL_CASES_PATH,
  casePath,
  companySearchPath,
  readCompanyOptions,
  readUserOptions,
  userSearchPath,
} from '../lib/caseClient'

const CRUD_PATH = 'legal_review/cases'

type Translate = ReturnType<typeof useT>

export type LegalCaseFormValues = {
  id?: string
  reference: string
  title: string
  description: string
  clientCompanyId: string
  responsibleUserId: string
  practiceArea: string
  status: string
  sourceInteractionId: string
  dueDate: string
  updatedAt?: string | null
}

async function loadOptions(path: string, reader: (payload: unknown) => CrudFieldOption[]): Promise<CrudFieldOption[]> {
  try {
    const call = await apiCall<unknown>(path, { headers: { 'x-om-forbidden-redirect': '0' } })
    return call.ok ? reader(call.result) : []
  } catch {
    return []
  }
}

async function resolveCompanyLabel(companyId: string): Promise<string> {
  const options = await loadOptions(
    `/api/customers/companies?ids=${encodeURIComponent(companyId)}&page=1&pageSize=1`,
    readCompanyOptions,
  )
  return options[0]?.label ?? companyId
}

async function resolveUserLabel(userId: string): Promise<string> {
  const options = await loadOptions(`/api/auth/users?id=${encodeURIComponent(userId)}&page=1&pageSize=1`, readUserOptions)
  return options[0]?.label ?? userId
}

function useCaseFields(t: Translate, seed: { client?: CrudFieldOption; lawyer?: CrudFieldOption }): CrudField[] {
  return React.useMemo<CrudField[]>(() => [
    { id: 'reference', label: t('legal_review.cases.fields.reference', 'Reference'), type: 'text', required: true, maxLength: 64 },
    { id: 'title', label: t('legal_review.cases.fields.title', 'Title'), type: 'text', required: true, maxLength: 200 },
    {
      id: 'clientCompanyId',
      label: t('legal_review.cases.fields.client', 'Client'),
      type: 'combobox',
      required: true,
      allowCustomValues: false,
      placeholder: t('legal_review.cases.fields.clientPlaceholder', 'Search CRM companies'),
      loadOptions: (query?: string) => loadOptions(companySearchPath(query ?? ''), readCompanyOptions),
      seedOptions: seed.client ? [seed.client] : undefined,
      resolveLabel: resolveCompanyLabel,
    },
    {
      id: 'description',
      label: t('legal_review.cases.fields.description', 'Description'),
      type: 'textarea',
      rows: 5,
      maxLength: 4000,
    },
    {
      id: 'responsibleUserId',
      label: t('legal_review.cases.fields.lawyer', 'Responsible lawyer'),
      type: 'combobox',
      allowCustomValues: false,
      placeholder: t('legal_review.cases.fields.lawyerPlaceholder', 'Search users'),
      loadOptions: (query?: string) => loadOptions(userSearchPath(query ?? ''), readUserOptions),
      seedOptions: seed.lawyer ? [seed.lawyer] : undefined,
      resolveLabel: resolveUserLabel,
    },
    {
      id: 'practiceArea',
      label: t('legal_review.cases.fields.practiceArea', 'Practice area'),
      type: 'select',
      options: LEGAL_PRACTICE_AREAS.map((area) => ({ value: area, label: t(`legal_review.cases.practiceArea.${area}`, area) })),
    },
    {
      id: 'status',
      label: t('legal_review.cases.fields.status', 'Status'),
      type: 'select',
      options: LEGAL_CASE_STATUSES.map((status) => ({ value: status, label: t(`legal_review.cases.status.${status}`, status) })),
    },
    { id: 'dueDate', label: t('legal_review.cases.fields.dueAt', 'Due date'), type: 'date' },
  ], [seed.client, seed.lawyer, t])
}

function useCaseGroups(t: Translate): CrudFormGroup[] {
  return React.useMemo<CrudFormGroup[]>(() => [
    { id: 'case', title: t('legal_review.cases.groups.case', 'Case'), column: 1, fields: ['reference', 'title', 'clientCompanyId', 'description'] },
    { id: 'handling', title: t('legal_review.cases.groups.handling', 'Handling'), column: 2, fields: ['responsibleUserId', 'practiceArea', 'status', 'dueDate'] },
  ], [t])
}

export function toDueAtIso(dueDate: unknown): string | null {
  if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return null
  const parsed = new Date(`${dueDate}T17:00:00`)
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function toDateInput(value: string | null): string {
  if (!value) return ''
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return ''
  const month = String(parsed.getMonth() + 1).padStart(2, '0')
  const day = String(parsed.getDate()).padStart(2, '0')
  return `${parsed.getFullYear()}-${month}-${day}`
}

function emptyToNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

/**
 * Builds the API payload. `sourceInteractionId` is not a form field, so it is
 * sent only on create (from the page query); an edit leaves the link untouched.
 */
export function buildCasePayload(
  values: LegalCaseFormValues,
  options: { sourceInteractionId?: string | null } = {},
): Record<string, unknown> {
  const sourceInteractionId = emptyToNull(options.sourceInteractionId)
  return {
    ...(values.id ? { id: values.id } : {}),
    reference: values.reference.trim(),
    title: values.title.trim(),
    description: emptyToNull(values.description),
    clientCompanyId: values.clientCompanyId,
    responsibleUserId: emptyToNull(values.responsibleUserId),
    practiceArea: values.practiceArea,
    status: values.status,
    dueAt: toDueAtIso(values.dueDate),
    ...(sourceInteractionId ? { sourceInteractionId } : {}),
  }
}

export function toCaseFormValues(item: LegalCaseItem): LegalCaseFormValues {
  return {
    id: item.id,
    reference: item.reference,
    title: item.title,
    description: item.description ?? '',
    clientCompanyId: item.clientCompanyId,
    responsibleUserId: item.responsibleUserId ?? '',
    practiceArea: item.practiceArea,
    status: item.status,
    sourceInteractionId: item.sourceInteractionId ?? '',
    dueDate: toDateInput(item.dueAt),
    updatedAt: item.updatedAt,
  }
}

function readCreatedId(result: unknown): string | undefined {
  if (!result || typeof result !== 'object') return undefined
  const id = (result as { id?: unknown }).id
  return typeof id === 'string' ? id : undefined
}

export function LegalCaseCreateForm({
  clientCompanyId,
  sourceInteractionId,
}: {
  clientCompanyId?: string | null
  sourceInteractionId?: string | null
}) {
  const t = useT()
  const fields = useCaseFields(t, {})
  const groups = useCaseGroups(t)
  const initialValues = React.useMemo<LegalCaseFormValues>(() => ({
    reference: buildDefaultCaseReference(new Date()),
    title: '',
    description: '',
    clientCompanyId: clientCompanyId ?? '',
    responsibleUserId: '',
    practiceArea: 'commercial',
    status: 'intake',
    sourceInteractionId: sourceInteractionId ?? '',
    dueDate: '',
  }), [clientCompanyId, sourceInteractionId])

  return (
    <CrudForm<LegalCaseFormValues>
      title={t('legal_review.cases.create.title', 'New legal case')}
      titleHeadingLevel={1}
      backHref={LEGAL_CASES_PATH}
      cancelHref={LEGAL_CASES_PATH}
      formVariant="default"
      formOperation="create"
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      submitLabel={t('legal_review.cases.create.submit', 'Create case')}
      successRedirect={(_values, result) =>
        withFlash(result?.resourceId ? casePath(result.resourceId) : LEGAL_CASES_PATH, t('legal_review.cases.flash.created', 'Legal case created'), 'success')
      }
      onSubmit={async (values) => {
        const call = await createCrud<{ id?: string }>(CRUD_PATH, buildCasePayload(values, { sourceInteractionId }))
        return { resourceId: readCreatedId(call.result) }
      }}
    />
  )
}

export function LegalCaseEditForm({ id }: { id: string }) {
  const t = useT()
  const [initial, setInitial] = React.useState<{ values: LegalCaseFormValues; item: LegalCaseItem } | null>(null)
  const [state, setState] = React.useState<'loading' | 'ready' | 'not_found' | 'error'>('loading')
  const seed = React.useMemo(() => ({
    client: initial ? { value: initial.item.clientCompanyId, label: initial.item.clientName } : undefined,
    lawyer: initial?.item.responsibleUserId && initial.item.responsibleLabel
      ? { value: initial.item.responsibleUserId, label: initial.item.responsibleLabel }
      : undefined,
  }), [initial])
  const fields = useCaseFields(t, seed)
  const groups = useCaseGroups(t)

  React.useEffect(() => {
    let cancelled = false
    setState('loading')
    fetchCrudList<LegalCaseItem>(CRUD_PATH, { id, pageSize: 1 })
      .then((data) => {
        if (cancelled) return
        const item = data?.items?.[0]
        if (!item) {
          setState('not_found')
          return
        }
        setInitial({ values: toCaseFormValues(item), item })
        setState('ready')
      })
      .catch(() => {
        if (!cancelled) setState('error')
      })
    return () => {
      cancelled = true
    }
  }, [id])

  if (state === 'not_found') {
    return (
      <RecordNotFoundState
        label={t('legal_review.cases.errors.notFound', 'Legal case not found.')}
        backHref={LEGAL_CASES_PATH}
        backLabel={t('legal_review.cases.actions.backToList', 'Back to legal cases')}
      />
    )
  }
  if (state === 'error') return <ErrorMessage label={t('legal_review.cases.errors.load', 'Could not load the legal case.')} />

  return (
    <CrudForm<LegalCaseFormValues>
      title={t('legal_review.cases.edit.title', 'Edit legal case')}
      titleHeadingLevel={1}
      backHref={casePath(id)}
      cancelHref={casePath(id)}
      formVariant="default"
      formOperation="update"
      resourceId={id}
      fields={fields}
      groups={groups}
      initialValues={initial?.values ?? toCaseFormValues({
        id,
        reference: '',
        title: '',
        description: null,
        clientCompanyId: '',
        clientName: '',
        responsibleUserId: null,
        responsibleLabel: null,
        practiceArea: 'commercial',
        status: 'intake',
        sourceInteractionId: null,
        dueAt: null,
        organizationId: '',
        createdAt: null,
        updatedAt: null,
      })}
      isLoading={state === 'loading'}
      loadingMessage={t('legal_review.cases.loading', 'Loading legal case…')}
      submitLabel={t('legal_review.cases.edit.submit', 'Save case')}
      successRedirect={withFlash(casePath(id), t('legal_review.cases.flash.saved', 'Legal case saved'), 'success')}
      deleteRedirect={withFlash(LEGAL_CASES_PATH, t('legal_review.cases.flash.deleted', 'Legal case deleted'), 'success')}
      onSubmit={async (values) => {
        await updateCrud(CRUD_PATH, buildCasePayload({ ...values, id }))
      }}
      onDelete={async () => {
        await deleteCrud(CRUD_PATH, id)
      }}
    />
  )
}
