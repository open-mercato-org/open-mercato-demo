export const features = [
  { id: 'delivery_projects.view', title: 'View delivery projects', module: 'delivery_projects' },
  {
    id: 'delivery_projects.manage',
    title: 'Manage delivery projects, teams, milestones and lead conversion',
    module: 'delivery_projects',
    dependsOn: ['delivery_projects.view'],
  },
  {
    id: 'delivery_projects.templates.manage',
    title: 'Manage milestone templates and BizDev pipeline settings',
    module: 'delivery_projects',
    dependsOn: ['delivery_projects.view'],
  },
]

export default features
