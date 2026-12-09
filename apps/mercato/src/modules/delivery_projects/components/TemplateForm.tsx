"use client"

import * as React from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { CrudForm, type CrudCustomFieldRenderProps, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { createCrud, deleteCrud, fetchCrudList, updateCrud } from '@open-mercato/ui/backend/utils/crud'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { withFlash } from '@open-mercato/ui/backend/utils/flash'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Input } from '@open-mercato/ui/primitives/input'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { DEFAULT_TEMPLATE_ITEMS, NAME_MAX_LENGTH, OFFSET_DAYS_MAX, TEMPLATE_ITEMS_MAX } from '../data/constants'
import type { TemplateItemDto, TemplateListItem } from './types'

const LIST_HREF = '/backend/delivery-projects/templates'
const API_PATH = 'delivery_projects/milestone-templates'

type TemplateFormValues = {
  id?: string
  name: string
  isDefault: boolean
  items: TemplateItemDto[]
  updatedAt?: string | null
}

type Translate = ReturnType<typeof useT>

function readItems(value: unknown): TemplateItemDto[] {
  if (!Array.isArray(value)) return []
  return value.map((entry, index) => {
    const record = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {}
    return {
      title: typeof record.title === 'string' ? record.title : '',
      offsetDays: Number(record.offsetDays) || 0,
      sequence: Number(record.sequence) || index + 1,
    }
  })
}

function TemplateItemsEditor({ value, setValue, error }: CrudCustomFieldRenderProps) {
  const t = useT()
  const items = readItems(value)
  const update = (index: number, patch: Partial<TemplateItemDto>) => {
    setValue(items.map((item, position) => (position === index ? { ...item, ...patch } : item)))
  }
  const remove = (index: number) => {
    setValue(items.filter((_, position) => position !== index).map((item, position) => ({ ...item, sequence: position + 1 })))
  }
  const add = () => {
    const lastOffset = items.length ? items[items.length - 1].offsetDays : 0
    setValue([...items, { title: '', offsetDays: lastOffset + 7, sequence: items.length + 1 }])
  }
  return (
    <div className="space-y-3" data-testid="template-items-editor">
      {items.length > 0 ? (
        <div className="flex items-center gap-3 pr-12 text-xs font-medium text-muted-foreground" aria-hidden>
          <span className="w-9 shrink-0" />
          <span className="flex-1">{t('delivery_projects.templates.fields.itemTitle', 'Milestone title')}</span>
          <span className="w-36 shrink-0">{t('delivery_projects.templates.fields.itemOffset', 'Days after start')}</span>
        </div>
      ) : null}
      <ol className="space-y-0">
        {items.map((item, index) => {
          const last = index === items.length - 1
          return (
            <li key={index} className="group/row relative flex gap-3">
              <div className="relative flex flex-col items-center">
                <span className="mt-1.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-background text-xs font-semibold text-muted-foreground">
                  {index + 1}
                </span>
                {last ? null : <span className="w-px flex-1 bg-border" aria-hidden />}
              </div>
              <div className="mb-2 flex min-w-0 flex-1 flex-wrap items-center gap-3 rounded-lg px-1 py-1 transition-colors group-hover/row:bg-muted/60">
                <Input
                  className="min-w-0 flex-1"
                  value={item.title}
                  maxLength={NAME_MAX_LENGTH}
                  aria-label={t('delivery_projects.templates.fields.itemTitle', 'Milestone title')}
                  placeholder={t('delivery_projects.templates.fields.itemTitle', 'Milestone title')}
                  onChange={(event) => update(index, { title: event.target.value })}
                />
                <div className="flex w-36 shrink-0 items-center gap-2">
                  <span className="shrink-0 text-sm text-muted-foreground">{t('delivery_projects.templates.fields.dayPrefix', 'Day +')}</span>
                  <Input
                    className="w-20"
                    type="number"
                    min={0}
                    max={OFFSET_DAYS_MAX}
                    value={String(item.offsetDays)}
                    aria-label={t('delivery_projects.templates.fields.itemOffset', 'Days after start')}
                    onChange={(event) => update(index, { offsetDays: Number(event.target.value) || 0 })}
                  />
                </div>
                <IconButton
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100"
                  aria-label={t('delivery_projects.templates.actions.removeItem', 'Remove milestone')}
                  onClick={() => remove(index)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </IconButton>
              </div>
            </li>
          )
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" variant="outline" disabled={items.length >= TEMPLATE_ITEMS_MAX} onClick={add}>
          <Plus className="size-4" aria-hidden />
          {t('delivery_projects.templates.actions.addItem', 'Add milestone')}
        </Button>
        <span className="text-xs text-muted-foreground">
          {t('delivery_projects.templates.fields.itemsCount', '{count} of {max} milestones', { count: items.length, max: TEMPLATE_ITEMS_MAX })}
        </span>
      </div>
      {error ? <p className="text-xs text-status-error-text">{error}</p> : null}
    </div>
  )
}

function useTemplateFields(t: Translate): CrudField[] {
  return React.useMemo<CrudField[]>(() => [
    { id: 'name', label: t('delivery_projects.templates.fields.name', 'Name'), type: 'text', required: true, maxLength: NAME_MAX_LENGTH },
    { id: 'isDefault', label: t('delivery_projects.templates.fields.isDefault', 'Use for new projects from won deals'), type: 'checkbox' },
    {
      id: 'items',
      label: t('delivery_projects.templates.fields.items', 'Milestones (max {max})', { max: TEMPLATE_ITEMS_MAX }),
      type: 'custom',
      rendersOwnError: true,
      component: (props) => <TemplateItemsEditor {...props} />,
    },
  ], [t])
}

function toPayload(values: TemplateFormValues, t: Translate): Record<string, unknown> {
  const items = readItems(values.items)
  if (items.length === 0) {
    throw createCrudFormError(t('delivery_projects.errors.templateItemsRequired', 'Add at least one milestone'), {
      items: t('delivery_projects.errors.templateItemsRequired', 'Add at least one milestone'),
    })
  }
  if (items.some((item) => !item.title.trim())) {
    throw createCrudFormError(t('delivery_projects.errors.titleRequired', 'Title is required'), {
      items: t('delivery_projects.errors.titleRequired', 'Title is required'),
    })
  }
  return {
    ...(values.id ? { id: values.id } : {}),
    name: values.name,
    isDefault: values.isDefault === true,
    items: items.map((item, index) => ({ title: item.title.trim(), offsetDays: item.offsetDays, sequence: index + 1 })),
  }
}

export function TemplateCreateForm() {
  const t = useT()
  const fields = useTemplateFields(t)
  const initialValues = React.useMemo<Partial<TemplateFormValues>>(
    () => ({ name: '', isDefault: false, items: DEFAULT_TEMPLATE_ITEMS.map((item) => ({ ...item })) }),
    [],
  )
  return (
    <CrudForm<TemplateFormValues>
      title={t('delivery_projects.templates.create.title', 'New milestone template')}
      titleHeadingLevel={1}
      backHref={LIST_HREF}
      cancelHref={LIST_HREF}
      fields={fields}
      initialValues={initialValues}
      submitLabel={t('delivery_projects.templates.create.submit', 'Create template')}
      successRedirect={withFlash(LIST_HREF, t('delivery_projects.flash.templateCreated', 'Template created'), 'success')}
      onSubmit={async (values) => {
        await createCrud(API_PATH, toPayload(values, t))
      }}
    />
  )
}

export function TemplateEditForm({ id }: { id: string }) {
  const t = useT()
  const fields = useTemplateFields(t)
  const [initial, setInitial] = React.useState<TemplateFormValues | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [notFound, setNotFound] = React.useState(false)
  const tRef = React.useRef(t)
  tRef.current = t

  React.useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      try {
        const data = await fetchCrudList<TemplateListItem>(API_PATH, { ids: id, pageSize: 1 })
        const item = data?.items?.[0]
        if (cancelled) return
        if (!item) {
          setNotFound(true)
          return
        }
        setInitial({ id: item.id, name: item.name, isDefault: item.isDefault, items: item.items, updatedAt: item.updatedAt })
      } catch (err) {
        if (!cancelled) setError(err instanceof Error && err.message ? err.message : tRef.current('delivery_projects.templates.error', 'Failed to load templates'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [id])

  if (loading) return <LoadingMessage label={t('delivery_projects.templates.loading', 'Loading template…')} />
  if (notFound) {
    return (
      <RecordNotFoundState
        label={t('delivery_projects.errors.templateNotFound', 'Template not found')}
        backHref={LIST_HREF}
        backLabel={t('delivery_projects.templates.back', 'Back to templates')}
      />
    )
  }
  if (error || !initial) return <ErrorMessage label={error ?? t('delivery_projects.templates.error', 'Failed to load templates')} />

  return (
    <CrudForm<TemplateFormValues>
      title={t('delivery_projects.templates.edit.title', 'Edit {name}', { name: initial.name })}
      titleHeadingLevel={1}
      backHref={LIST_HREF}
      cancelHref={LIST_HREF}
      fields={fields}
      initialValues={initial}
      submitLabel={t('delivery_projects.templates.edit.submit', 'Save template')}
      successRedirect={withFlash(LIST_HREF, t('delivery_projects.flash.templateSaved', 'Template saved'), 'success')}
      onSubmit={async (values) => {
        await updateCrud(API_PATH, toPayload({ ...values, id }, t))
      }}
      onDelete={async () => {
        await deleteCrud(API_PATH, id)
      }}
      deleteRedirect={withFlash(LIST_HREF, t('delivery_projects.flash.templateDeleted', 'Template deleted'), 'success')}
    />
  )
}
