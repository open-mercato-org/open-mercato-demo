export const features = [
  { id: 'crm_demo.view', title: 'View the Smart CRM demo', module: 'crm_demo' },
  {
    id: 'crm_demo.manage',
    title: 'Run the Smart CRM demo (new orders, approvals, pricing rules, reset)',
    module: 'crm_demo',
    dependsOn: ['crm_demo.view'],
  },
]

export default features
