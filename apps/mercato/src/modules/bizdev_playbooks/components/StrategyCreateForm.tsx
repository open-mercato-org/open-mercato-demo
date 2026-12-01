"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { CrudForm, type CrudField } from '@open-mercato/ui/backend/CrudForm'
import { createCrud } from '@open-mercato/ui/backend/utils/crud'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { LIMITS } from '../data/validators'

const LIST_HREF = '/backend/bizdev/strategies'
const API_PATH = 'bizdev_playbooks/strategies'

type StrategyCreateValues = {
  name: string
  description: string
}

export function StrategyCreateForm() {
  const t = useT()
  const router = useRouter()
  const fields = React.useMemo<CrudField[]>(() => [
    {
      id: 'name',
      label: t('bizdev_playbooks.strategies.fields.name', 'Name'),
      type: 'text',
      required: true,
      maxLength: LIMITS.strategyName,
    },
    {
      id: 'description',
      label: t('bizdev_playbooks.strategies.fields.description', 'Description'),
      type: 'textarea',
      rows: 3,
      maxLength: LIMITS.strategyDescription,
      showCount: true,
    },
  ], [t])
  const initialValues = React.useMemo<StrategyCreateValues>(() => ({ name: '', description: '' }), [])

  return (
    <CrudForm<StrategyCreateValues>
      title={t('bizdev_playbooks.strategies.create.title', 'New strategy')}
      titleHeadingLevel={1}
      backHref={LIST_HREF}
      cancelHref={LIST_HREF}
      entityId="bizdev_playbooks:bizdev_strategy"
      fields={fields}
      initialValues={initialValues}
      submitLabel={t('bizdev_playbooks.strategies.create.submit', 'Create strategy')}
      onSubmit={async (values) => {
        const description = values.description?.trim() ?? ''
        const call = await createCrud<{ id?: string }>(API_PATH, {
          name: values.name?.trim() ?? '',
          description: description.length ? description : null,
        })
        flash(t('bizdev_playbooks.strategies.flash.created', 'Strategy created with draft v1'), 'success')
        const createdId = call.result?.id
        router.push(createdId ? `${LIST_HREF}/${createdId}` : LIST_HREF)
      }}
    />
  )
}
