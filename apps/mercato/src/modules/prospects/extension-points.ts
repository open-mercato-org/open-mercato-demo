import { defineModuleExtensionPoints, injectionExtensionHost } from '@open-mercato/shared/modules/widgets/extension-points'

export type CompanyDetailInjectionContext = {
  companyId: string
  strategyId: string | null
}

export type ProspectWorkspaceSurface = 'company-detail' | 'work-list'

export type ProspectWorkspaceInjectionContext = {
  prospectId: string
  customerCompanyId: string
  strategyId: string | null
  surface: ProspectWorkspaceSurface
  onChanged?: () => void
}

export const extensionPoints = defineModuleExtensionPoints({
  moduleId: 'prospects',
  hosts: {
    companyDetailActivity: injectionExtensionHost({
      family: 'detail',
      spotId: 'prospects.company.detail:activity',
      supported: ['render-widget'],
      contextContract: 'prospects.company.detail.v1',
      source: 'components/CompanyProspectDetail.tsx',
    }),
    prospectWorkspace: injectionExtensionHost({
      family: 'detail',
      spotId: 'prospects.prospect:workspace',
      supported: ['render-widget'],
      contextContract: 'prospects.prospect.workspace.v1',
      source: ['components/CompanyProspectDetail.tsx', 'components/ProspectDrawer.tsx'],
    }),
  },
})

export default extensionPoints
