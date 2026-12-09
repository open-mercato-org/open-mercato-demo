"use client"

import * as React from 'react'
import { TagsInput } from '@open-mercato/ui/backend/inputs/TagsInput'

export type SuggestionOption = { value: string; label: string }

type SuggestedTagsInputProps = {
  value: string[]
  onChange: (next: string[]) => void
  suggestions: SuggestionOption[]
  placeholder?: string
  disabled?: boolean
  allowCustomValues?: boolean
}

export function SuggestedTagsInput({ value, onChange, suggestions, placeholder, disabled, allowCustomValues = true }: SuggestedTagsInputProps) {
  const [focused, setFocused] = React.useState(false)
  return (
    <div
      className="min-w-0 flex-1"
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false)
      }}
    >
      <TagsInput
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        disabled={disabled}
        allowCustomValues={allowCustomValues}
        suggestions={focused ? suggestions : []}
        selectedOptions={suggestions.filter((option) => value.includes(option.value))}
      />
    </div>
  )
}

export function useCountryOptions(locale: string, codes: readonly string[]): SuggestionOption[] {
  return React.useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([locale], { type: 'region' })
    } catch {
      names = null
    }
    return codes.map((code) => ({ value: code, label: `${names?.of(code) ?? code} (${code})` }))
  }, [locale, codes])
}
