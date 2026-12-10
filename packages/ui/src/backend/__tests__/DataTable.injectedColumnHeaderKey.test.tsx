/**
 * @jest-environment jsdom
 */
import * as React from 'react'
import { render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { I18nProvider } from '@open-mercato/shared/lib/i18n/context'
import { DataTable } from '../DataTable'

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), prefetch: jest.fn(), refresh: jest.fn() }),
}))

jest.mock('../injection/useInjectionDataWidgets', () => ({
  useInjectionDataWidgets: (spotId: string) =>
    spotId === 'data-table:tests.header-key:columns'
      ? {
          widgets: [
            {
              metadata: { id: 'tests.header-key.column' },
              columns: [{ id: 'country', header: 'Country', headerKey: 'tests.columns.country', accessorKey: 'id' }],
            },
          ],
          isLoading: false,
          error: null,
        }
      : { widgets: [], isLoading: false, error: null },
}))

jest.mock('@open-mercato/shared/modules/widgets/injection-loader', () => ({
  getInjectionRegistryVersion: () => 0,
  subscribeToInjectionRegistryChanges: () => () => {},
  loadInjectionWidgetsForSpot: jest.fn(async () => []),
  loadInjectionDataWidgetsForSpot: jest.fn(async () => []),
}))

function Harness() {
  const queryClient = React.useMemo(() => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } }), [])
  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider locale="pl" dict={{ 'tests.columns.country': 'Kraj' }}>
        <DataTable
          columns={[{ id: 'reference', accessorKey: 'reference', header: 'Reference' }] as never}
          data={[{ id: '1', reference: 'R-1' }] as never}
          extensionTableId="tests.header-key"
        />
      </I18nProvider>
    </QueryClientProvider>
  )
}

describe('DataTable injected column headers', () => {
  it('translates an injected column header through its headerKey', async () => {
    render(<Harness />)
    await waitFor(() => expect(screen.getByText('Kraj')).toBeTruthy())
    expect(screen.queryByText('Country')).toBeNull()
  })
})
