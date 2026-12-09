"use client"

import * as React from 'react'
import { CrudForm, type CrudCustomFieldRenderProps, type CrudField, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { updateCrud } from '@open-mercato/ui/backend/utils/crud'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useLocale, useT } from '@open-mercato/shared/lib/i18n/context'
import type { StrategyVersionListItem } from '../api/strategy-versions/route'
import { LIMITS } from '../data/validators'
import { COUNTRY_CODES, INDUSTRY_SUGGESTIONS } from '../lib/vocabulary'
import { asStringList } from '../lib/ruleTree'
import { SuggestedTagsInput, useCountryOptions } from './SuggestedTags'
import {
  ThresholdsEditor,
  TargetSeatsEditor,
  TriggersEditor,
  WeightsEditor,
  readSeatRows,
  readThresholds,
  readTriggerRows,
  readWeights,
  weightsSum,
} from './VersionEditors'

const API_PATH = 'bizdev_playbooks/strategy-versions'

type Translate = ReturnType<typeof useT>

export type VersionFormValues = {
  id: string
  segment: string
  industries: string[]
  geographies: string[]
  sizeMin: string | number | null
  sizeMax: string | number | null
  targetSeats: unknown
  triggers: unknown
  weights: unknown
  bandThresholds: unknown
  confidenceThreshold: string | number
  changelog: string
  updatedAt?: string | null
}

export function toVersionFormValues(version: StrategyVersionListItem): VersionFormValues {
  return {
    id: version.id,
    segment: version.segment,
    industries: version.industries,
    geographies: version.geographies,
    sizeMin: version.sizeMin,
    sizeMax: version.sizeMax,
    targetSeats: version.targetSeats.map((seat) => ({ ...seat })),
    triggers: version.triggers.map((trigger) => ({ ...trigger })),
    weights: version.weights ?? { fit: 40, warmth: 30, timing: 30 },
    bandThresholds: version.bandThresholds ?? { hot: 70, warm: 45 },
    confidenceThreshold: version.confidenceThreshold,
    changelog: version.changelog ?? '',
    updatedAt: version.updatedAt,
  }
}

function toOptionalInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? Math.round(parsed) : null
}

export function buildVersionPayload(values: Partial<VersionFormValues>, t: Translate): Record<string, unknown> {
  const weights = readWeights(values.weights)
  const thresholds = readThresholds(values.bandThresholds)
  const fieldErrors: Record<string, string> = {}
  if (weightsSum(weights) !== 100) fieldErrors.weights = t('bizdev_playbooks.errors.weightsSum', 'Weights must add up to 100.')
  if (!(thresholds.warm > 0 && thresholds.warm < thresholds.hot && thresholds.hot <= 100)) {
    fieldErrors.bandThresholds = t('bizdev_playbooks.errors.thresholdsOrder', 'Thresholds must satisfy 0 < warm < hot ≤ 100.')
  }
  const sizeMin = toOptionalInt(values.sizeMin)
  const sizeMax = toOptionalInt(values.sizeMax)
  if (sizeMin !== null && sizeMax !== null && sizeMin > sizeMax) {
    fieldErrors.sizeMax = t('bizdev_playbooks.errors.sizeRange', 'Minimum size cannot exceed maximum size.')
  }
  const seats = readSeatRows(values.targetSeats)
  if (seats.some((seat) => !seat.title.trim())) {
    fieldErrors.targetSeats = t('bizdev_playbooks.errors.seatTitleRequired', 'Every seat needs a title.')
  }
  const triggers = readTriggerRows(values.triggers)
  if (triggers.some((trigger) => !trigger.key.trim() || !trigger.label.trim())) {
    fieldErrors.triggers = t('bizdev_playbooks.errors.triggerIncomplete', 'Every trigger needs a key and a label.')
  }
  const firstError = Object.values(fieldErrors)[0]
  if (firstError) throw createCrudFormError(firstError, fieldErrors)
  const confidence = Number(values.confidenceThreshold)
  return {
    id: values.id,
    segment: (values.segment ?? '').trim(),
    industries: asStringList(values.industries),
    geographies: asStringList(values.geographies),
    sizeMin,
    sizeMax,
    targetSeats: seats.map((seat) => ({
      title: seat.title.trim(),
      seniority: seat.seniority.trim() || null,
      department: seat.department.trim() || null,
      priority: seat.priority,
    })),
    triggers: triggers.map((trigger) => ({ key: trigger.key.trim(), label: trigger.label.trim(), maxAgeDays: trigger.maxAgeDays })),
    weights,
    bandThresholds: thresholds,
    confidenceThreshold: Number.isFinite(confidence) ? confidence : 0.7,
    changelog: values.changelog?.trim() ? values.changelog.trim() : null,
  }
}

function useVersionFields(t: Translate): CrudField[] {
  const locale = useLocale()
  const countryOptions = useCountryOptions(locale, COUNTRY_CODES)
  return React.useMemo<CrudField[]>(() => [
    {
      id: 'segment',
      label: t('bizdev_playbooks.version.fields.segment', 'Segment'),
      type: 'textarea',
      rows: 3,
      maxLength: LIMITS.segment,
      showCount: true,
    },
    {
      id: 'industries',
      label: t('bizdev_playbooks.version.fields.industries', 'Industries'),
      type: 'custom',
      component: (props: CrudCustomFieldRenderProps) => (
        <SuggestedTagsInput
          value={asStringList(props.value)}
          onChange={(next) => props.setValue(next)}
          disabled={props.disabled}
          suggestions={INDUSTRY_SUGGESTIONS.map((industry) => ({ value: industry, label: industry }))}
          placeholder={t('bizdev_playbooks.version.placeholder.industries', 'Pick a suggestion or type your own and press Enter')}
        />
      ),
      description: t('bizdev_playbooks.version.help.industries', 'Stored in lower case, e.g. logistics, 3pl.'),
    },
    {
      id: 'geographies',
      label: t('bizdev_playbooks.version.fields.geographies', 'Geographies'),
      type: 'custom',
      component: (props: CrudCustomFieldRenderProps) => (
        <SuggestedTagsInput
          value={asStringList(props.value)}
          onChange={(next) => props.setValue(next)}
          disabled={props.disabled}
          suggestions={countryOptions}
          placeholder={t('bizdev_playbooks.version.placeholder.geographies', 'Type a country name or code, e.g. Germany or DE')}
        />
      ),
      description: t('bizdev_playbooks.version.help.geographies', 'Pick countries from the list; they are stored as ISO codes (DE, PL).'),
    },
    { id: 'sizeMin', label: t('bizdev_playbooks.version.fields.sizeMin', 'Minimum employees'), type: 'number' },
    { id: 'sizeMax', label: t('bizdev_playbooks.version.fields.sizeMax', 'Maximum employees'), type: 'number' },
    {
      id: 'targetSeats',
      label: t('bizdev_playbooks.version.fields.targetSeats', 'Target seats'),
      type: 'custom',
      rendersOwnError: true,
      component: TargetSeatsEditor,
    },
    {
      id: 'triggers',
      label: t('bizdev_playbooks.version.fields.triggers', 'Dated triggers'),
      type: 'custom',
      rendersOwnError: true,
      component: TriggersEditor,
      description: t('bizdev_playbooks.version.help.triggers', 'The key matches a confirmed fact key, e.g. trigger:new_coo.'),
    },
    {
      id: 'weights',
      label: t('bizdev_playbooks.version.fields.weights', 'Score weights'),
      type: 'custom',
      rendersOwnError: true,
      component: WeightsEditor,
    },
    {
      id: 'bandThresholds',
      label: t('bizdev_playbooks.version.fields.bandThresholds', 'Band thresholds'),
      type: 'custom',
      rendersOwnError: true,
      component: ThresholdsEditor,
    },
    {
      id: 'confidenceThreshold',
      label: t('bizdev_playbooks.version.fields.confidenceThreshold', 'Fact confidence threshold'),
      type: 'number',
      description: t('bizdev_playbooks.version.help.confidenceThreshold', 'Between 0 and 1. Facts below it stay Likely until a person confirms them.'),
    },
    {
      id: 'changelog',
      label: t('bizdev_playbooks.version.fields.changelog', 'Changelog'),
      type: 'textarea',
      rows: 2,
      maxLength: LIMITS.changelog,
      showCount: true,
    },
  ], [t, countryOptions])
}

export function VersionDraftForm({
  version,
  title,
  extraActions,
  onSaved,
}: {
  version: StrategyVersionListItem
  title: string
  extraActions?: React.ReactNode
  onSaved: () => void
}) {
  const t = useT()
  const fields = useVersionFields(t)
  const groups = React.useMemo<CrudFormGroup[]>(() => [
    {
      id: 'targeting',
      title: t('bizdev_playbooks.version.groups.targeting', 'Targeting'),
      column: 1,
      fields: ['segment', 'industries', 'geographies', 'sizeMin', 'sizeMax'],
    },
    {
      id: 'seats',
      title: t('bizdev_playbooks.version.groups.seats', 'Buying committee'),
      description: t('bizdev_playbooks.version.groups.seatsDescription', 'Roles to reach at each target company, in the order you want to approach them.'),
      column: 1,
      fields: ['targetSeats'],
    },
    {
      id: 'timing',
      title: t('bizdev_playbooks.version.groups.timing', 'Timing'),
      description: t('bizdev_playbooks.version.groups.timingDescription', 'Recent events that make a company worth contacting now.'),
      column: 1,
      fields: ['triggers'],
    },
    {
      id: 'scoring',
      title: t('bizdev_playbooks.version.groups.scoring', 'Scoring'),
      column: 2,
      fields: ['weights', 'bandThresholds', 'confidenceThreshold', 'changelog'],
    },
  ], [t])
  const initialValues = React.useMemo(() => toVersionFormValues(version), [version])

  return (
    <CrudForm<VersionFormValues>
      key={`${version.id}-${version.updatedAt ?? 'loading'}`}
      title={title}
      titleHeadingLevel={2}
      embedded
      entityId="bizdev_playbooks:bizdev_strategy_version"
      fields={fields}
      groups={groups}
      initialValues={initialValues}
      submitLabel={t('bizdev_playbooks.version.save', 'Save draft')}
      extraActions={extraActions}
      onSubmit={async (values) => {
        await updateCrud(API_PATH, buildVersionPayload({ ...values, id: version.id }, t))
        flash(t('bizdev_playbooks.version.flash.saved', 'Draft saved'), 'success')
        onSaved()
      }}
    />
  )
}
