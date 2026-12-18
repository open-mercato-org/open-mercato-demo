"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { NewOrderButton } from '../../../components/NewOrderButton'

export default function NewOrderWidget(_props: InjectionWidgetComponentProps<Record<string, unknown>, Record<string, unknown>>) {
  return <NewOrderButton />
}
