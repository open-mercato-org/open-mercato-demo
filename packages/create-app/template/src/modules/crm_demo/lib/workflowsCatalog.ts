export type DemoWorkflowKey = 'intake' | 'monitoring' | 'followUp'

export type DemoStepExample = 'fields' | 'price' | 'reply' | 'missing' | 'monitor' | 'followUp'

export type DemoStepInfo = {
  stepId: string
  icon: string
  name: string
  role: string
  copy: string
  example: DemoStepExample
}

export type DemoWorkflowBranch = { key: string; label: string; steps: string[] }

export type DemoWorkflowSpec = {
  key: DemoWorkflowKey
  workflowId: string
  name: string
  description: string
  icon: string
  defaultStepId: string
  main: string[]
  branches: DemoWorkflowBranch[]
  steps: DemoStepInfo[]
}

export const DEMO_WORKFLOWS: Record<DemoWorkflowKey, DemoWorkflowSpec> = {
  intake: {
    key: 'intake',
    workflowId: 'crm_demo.new_deal_intake',
    name: 'New deal intake',
    description: 'Read the email, check the brief and prepare a draft.',
    icon: 'inbox',
    defaultStepId: 'check',
    main: ['inbox', 'read', 'check'],
    branches: [
      { key: 'complete', label: 'Complete', steps: ['price', 'quote', 'write', 'ready'] },
      { key: 'missing', label: 'Missing data', steps: ['missing'] },
    ],
    steps: [
      { stepId: 'inbox', icon: '@outlook', name: 'New email in Outlook', role: 'Trigger', copy: 'Create a deal in New requests and keep the original message with the customer record.', example: 'fields' },
      { stepId: 'read', icon: 'sparkles', name: 'Read request', role: 'AI estimator', copy: 'Extract the roof surface, panel system, pitch, ridge length and delivery city from the email.', example: 'fields' },
      { stepId: 'check', icon: 'git-branch', name: 'All details present?', role: 'Condition', copy: 'Choose the next action based on the information supplied by the customer.', example: 'fields' },
      { stepId: 'price', icon: 'calculator', name: 'Calculate price', role: 'Pricing engine', copy: 'Use saved rates, allowances, pack sizes and delivery rules. Store the result with this specific deal.', example: 'price' },
      { stepId: 'quote', icon: 'file-text', name: 'Create quote', role: 'Document', copy: 'Issue a numbered quote in Quotes. Put the link on the deal while the reply is being written.', example: 'price' },
      { stepId: 'write', icon: 'pencil-line', name: 'Draft reply + PDF', role: 'AI writer', copy: 'Explain the price and cutting allowance. Attach the PDF that belongs to this customer.', example: 'reply' },
      { stepId: 'ready', icon: 'square-kanban', name: 'Move to Drafts ready', role: 'Update deal', copy: 'The salesperson checks the draft and attachment. The message waits here until someone approves it.', example: 'reply' },
      { stepId: 'missing', icon: 'message-circle', name: 'Ask for missing details', role: 'AI writer', copy: 'Draft a clarification email using only the missing fields. Skip the pricing engine and PDF. The card stays in New requests until the customer answers.', example: 'missing' },
    ],
  },
  monitoring: {
    key: 'monitoring',
    workflowId: 'crm_demo.quote_monitoring',
    name: 'Quote monitoring',
    description: 'Track sent quotes and notify sales in Teams.',
    icon: 'bell',
    defaultStepId: 'notify',
    main: ['sent', 'move', 'watch', 'notify'],
    branches: [],
    steps: [
      { stepId: 'sent', icon: '@outlook', name: 'Quote email sent', role: 'Trigger', copy: 'Start after the approved email with its quote attachment has been sent.', example: 'monitor' },
      { stepId: 'move', icon: 'square-kanban', name: 'Move to Quotes sent', role: 'Update deal', copy: 'Move only the approved deal. Keep the final email, quote and customer details together.', example: 'monitor' },
      { stepId: 'watch', icon: 'mail-open', name: 'Customer replies', role: 'Wait for reply', copy: 'Match the incoming email to the original conversation and quote number. Unrelated mail is ignored.', example: 'monitor' },
      { stepId: 'notify', icon: '@microsoft-teams', name: 'Notify sales in Teams', role: 'Notification', copy: 'Post a reply alert in Sales / Quote replies and flag the original deal for review.', example: 'monitor' },
    ],
  },
  followUp: {
    key: 'followUp',
    workflowId: 'crm_demo.quote_follow_up',
    name: 'Quote follow-up',
    description: 'Prepare a reminder after three business days without a reply.',
    icon: 'timer',
    defaultStepId: 'reminder',
    main: ['sent', 'wait', 'silent'],
    branches: [
      { key: 'noReply', label: 'No reply', steps: ['reminder'] },
      { key: 'replied', label: 'Replied', steps: [] },
    ],
    steps: [
      { stepId: 'sent', icon: 'send', name: 'Quote email sent', role: 'Trigger', copy: 'Start when the salesperson sends an approved quote.', example: 'followUp' },
      { stepId: 'wait', icon: 'clock', name: 'Wait 3 business days', role: 'Delay', copy: 'Check the existing conversation when the waiting period ends.', example: 'followUp' },
      { stepId: 'silent', icon: 'git-branch', name: 'Still no reply?', role: 'Condition', copy: 'Stop if the customer replied. Otherwise prepare a reminder.', example: 'followUp' },
      { stepId: 'reminder', icon: 'pencil-line', name: 'Draft a follow-up', role: 'AI writer', copy: 'Use the same thread and reference the original quote. Leave the reminder for the sales rep to approve.', example: 'followUp' },
    ],
  },
}

export const ACTIVE_WORKFLOW_KEYS: readonly DemoWorkflowKey[] = ['intake', 'monitoring']

export const EXAMPLE_FIELDS: ReadonlyArray<{ labelKey: string; label: string; value: string }> = [
  { labelKey: 'crm_demo.workflows.fields.area', label: 'Roof area', value: '240 m²' },
  { labelKey: 'crm_demo.workflows.fields.panel', label: 'Panel type', value: 'Standing seam steel' },
  { labelKey: 'crm_demo.workflows.fields.pitch', label: 'Pitch', value: '35°' },
  { labelKey: 'crm_demo.workflows.fields.ridge', label: 'Ridge length', value: '12 m' },
  { labelKey: 'crm_demo.workflows.fields.city', label: 'Delivery city', value: 'Utrecht' },
]

export const FOLLOW_UP_PREVIEW = 'Hi Anna,\n\nHave you had a chance to review our quote for Riverside Yard? I’d be happy to go over quantities or delivery dates.\n\nBest,\nAlex'

export const MISSING_EXAMPLE_COMPANIES: ReadonlyArray<{ seedKey: string; company: string; missingLabel: string; missingLabelKey: string }> = [
  { seedKey: 'northline', company: 'Northline Homes', missingLabel: 'Pitch', missingLabelKey: 'crm_demo.workflows.missing.pitch' },
  { seedKey: 'forma', company: 'Forma Studio', missingLabel: 'Area', missingLabelKey: 'crm_demo.workflows.missing.area' },
]

export function demoStepInfo(key: DemoWorkflowKey, stepId: string): DemoStepInfo | null {
  return DEMO_WORKFLOWS[key].steps.find((step) => step.stepId === stepId) ?? null
}
