export const CRM_DEMO_PALETTE = {
  ink: '#1D1D1D',
  muted: '#666666',
  border: '#E1E1E1',
  input: '#D9D9D9',
  background: '#FFFFFF',
  sidebar: '#FAFAFA',
  lane: '#F2F2F2',
  primary: '#202020',
  primaryHover: '#393939',
  accent: '#EFEFEF',
  accentStrong: '#E8E8E8',
  ring: '#8A8A8A',
} as const

export const CRM_DEMO_FONT_STACK = '"Geist", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

export const CRM_DEMO_MONO_STACK = '"Geist Mono", ui-monospace, "SFMono-Regular", "SF Mono", Consolas, monospace'

export const CRM_DEMO_FONT_STYLESHEET =
  'https://fonts.googleapis.com/css2?family=Geist:wght@400;450;500;550;600;700&family=Geist+Mono:wght@400;500&display=swap'

export const CRM_DEMO_THEME_ATTRIBUTE = 'data-crm-demo-theme'

export const CRM_DEMO_SESSION_KEYS = {
  pendingReply: 'crm_demo.pendingReply',
  askAiConversation: 'crm_demo.askAi.conversation',
  askAiOpen: 'crm_demo.askAi.open',
} as const

export const CRM_DEMO_ASK_AI_STATE_EVENT = 'crm-demo:ask-ai-state'

const SHARED_TOKENS: Record<string, string> = {
  '--font-geist-sans': CRM_DEMO_FONT_STACK,
  '--font-sans': CRM_DEMO_FONT_STACK,
  '--font-geist-mono': CRM_DEMO_MONO_STACK,
  '--radius': '0.5rem',
  '--radius-content-card': '0.875rem',
  '--radius-alert': '0.6875rem',
  '--radius-selection-card': '0.6875rem',
  '--radius-textarea': '0.625rem',
  '--radius-upload': '0.6875rem',
  '--shadow-xs': '0 1px 2px rgb(0 0 0 / 0.03)',
  '--shadow-sm': '0 1px 2px rgb(0 0 0 / 0.04)',
  '--shadow-md': '0 2px 6px rgb(0 0 0 / 0.05)',
  '--shadow-lg': '0 8px 24px rgb(0 0 0 / 0.07)',
  '--shadow-xl': '0 14px 32px rgb(0 0 0 / 0.08)',
}

const LIGHT_TOKENS: Record<string, string> = {
  '--background': CRM_DEMO_PALETTE.background,
  '--foreground': CRM_DEMO_PALETTE.ink,
  '--card': CRM_DEMO_PALETTE.background,
  '--card-foreground': CRM_DEMO_PALETTE.ink,
  '--popover': CRM_DEMO_PALETTE.background,
  '--popover-foreground': CRM_DEMO_PALETTE.ink,
  '--primary': CRM_DEMO_PALETTE.primary,
  '--primary-hover': CRM_DEMO_PALETTE.primaryHover,
  '--primary-foreground': '#FFFFFF',
  '--secondary': CRM_DEMO_PALETTE.lane,
  '--secondary-foreground': CRM_DEMO_PALETTE.ink,
  '--muted': '#F3F3F3',
  '--muted-foreground': CRM_DEMO_PALETTE.muted,
  '--accent': CRM_DEMO_PALETTE.accent,
  '--accent-foreground': CRM_DEMO_PALETTE.ink,
  '--border': CRM_DEMO_PALETTE.border,
  '--input': CRM_DEMO_PALETTE.input,
  '--ring': CRM_DEMO_PALETTE.ring,
  '--sidebar': CRM_DEMO_PALETTE.sidebar,
  '--sidebar-foreground': CRM_DEMO_PALETTE.ink,
  '--sidebar-primary': CRM_DEMO_PALETTE.primary,
  '--sidebar-primary-foreground': '#FFFFFF',
  '--sidebar-accent': CRM_DEMO_PALETTE.accentStrong,
  '--sidebar-accent-foreground': CRM_DEMO_PALETTE.ink,
  '--sidebar-border': CRM_DEMO_PALETTE.border,
  '--sidebar-ring': CRM_DEMO_PALETTE.ring,
  '--chart-1': '#262626',
  '--chart-2': '#5C5C5C',
  '--chart-3': '#8A8A8A',
  '--chart-4': '#B4B4B4',
  '--chart-5': '#D6D6D6',
  '--status-info-bg': '#F3F5F8',
  '--status-info-text': '#2F3A4C',
  '--status-info-border': '#D5DBE5',
  '--status-info-icon': '#56657D',
  '--status-success-bg': '#F1F7F3',
  '--status-success-text': '#1F4D33',
  '--status-success-border': '#CFE3D6',
  '--status-success-icon': '#3A7A55',
  '--status-warning-bg': '#FBF7EE',
  '--status-warning-text': '#5E4514',
  '--status-warning-border': '#EADDBB',
  '--status-warning-icon': '#A27A26',
  '--status-neutral-bg': '#F3F3F3',
  '--status-neutral-text': '#3D3D3D',
  '--status-neutral-border': CRM_DEMO_PALETTE.border,
  '--status-neutral-icon': '#767676',
}

const DARK_TOKENS: Record<string, string> = {
  '--background': '#151515',
  '--foreground': '#EDEDED',
  '--card': '#1B1B1B',
  '--card-foreground': '#EDEDED',
  '--popover': '#1B1B1B',
  '--popover-foreground': '#EDEDED',
  '--primary': '#EDEDED',
  '--primary-hover': '#D4D4D4',
  '--primary-foreground': '#161616',
  '--secondary': '#232323',
  '--secondary-foreground': '#EDEDED',
  '--muted': '#222222',
  '--muted-foreground': '#A3A3A3',
  '--accent': '#2A2A2A',
  '--accent-foreground': '#EDEDED',
  '--border': '#2E2E2E',
  '--input': '#363636',
  '--ring': '#707070',
  '--sidebar': '#121212',
  '--sidebar-foreground': '#EDEDED',
  '--sidebar-primary': '#EDEDED',
  '--sidebar-primary-foreground': '#161616',
  '--sidebar-accent': '#262626',
  '--sidebar-accent-foreground': '#EDEDED',
  '--sidebar-border': '#2A2A2A',
  '--sidebar-ring': '#707070',
}

export function crmDemoThemeTokens(dark: boolean): Record<string, string> {
  return dark ? { ...SHARED_TOKENS, ...DARK_TOKENS } : { ...SHARED_TOKENS, ...LIGHT_TOKENS }
}

const THEMED = `html[${CRM_DEMO_THEME_ATTRIBUTE}="on"]`

export function crmDemoThemeCss(): string {
  return [
    `${THEMED} body { font-family: var(--font-geist-sans); -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; font-feature-settings: "ss01" 0; letter-spacing: -0.003em; }`,
    `${THEMED} h1, ${THEMED} h2, ${THEMED} h3 { letter-spacing: -0.012em; }`,
    `${THEMED} [data-slot="button"] { font-weight: 520; }`,
    `${THEMED} [data-slot="card"] { box-shadow: none; }`,
  ].join('\n')
}
