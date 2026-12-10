export const SELENA_BRAND = {
  navy: '#0D237D',
  navyHover: '#0A1B63',
  navyDeep: '#152A7B',
  blue: '#2A4EEF',
  blueStrong: '#1032CF',
  ink: '#1D1D1B',
  surface: '#F4F4F4',
  border: '#E6E7E7',
  input: '#D6D6D6',
  muted: '#5C5C5A',
} as const

export const SELENA_FONT_STACK = '"Source Sans 3", "Source Sans Pro", Arial, sans-serif'

export const SELENA_FONT_STYLESHEET = 'https://fonts.googleapis.com/css2?family=Source+Sans+3:wght@400;600;700&display=swap'

export const SELENA_THEME_ATTRIBUTE = 'data-selena-theme'

const SHARED_TOKENS: Record<string, string> = {
  '--font-geist-sans': SELENA_FONT_STACK,
  '--font-sans': SELENA_FONT_STACK,
  '--radius': '0.25rem',
  '--radius-content-card': '0.375rem',
  '--radius-alert': '0.375rem',
}

const LIGHT_TOKENS: Record<string, string> = {
  '--foreground': SELENA_BRAND.ink,
  '--card-foreground': SELENA_BRAND.ink,
  '--popover-foreground': SELENA_BRAND.ink,
  '--primary': SELENA_BRAND.navy,
  '--primary-hover': SELENA_BRAND.navyHover,
  '--primary-foreground': '#FFFFFF',
  '--secondary': SELENA_BRAND.surface,
  '--secondary-foreground': SELENA_BRAND.navy,
  '--muted': SELENA_BRAND.surface,
  '--muted-foreground': SELENA_BRAND.muted,
  '--accent': '#EEF1FB',
  '--accent-foreground': SELENA_BRAND.navy,
  '--border': SELENA_BRAND.border,
  '--input': SELENA_BRAND.input,
  '--ring': SELENA_BRAND.blue,
  '--sidebar': '#FFFFFF',
  '--sidebar-foreground': SELENA_BRAND.ink,
  '--sidebar-primary': SELENA_BRAND.navy,
  '--sidebar-primary-foreground': '#FFFFFF',
  '--sidebar-accent': '#EEF1FB',
  '--sidebar-accent-foreground': SELENA_BRAND.navy,
  '--sidebar-border': SELENA_BRAND.border,
  '--sidebar-ring': SELENA_BRAND.blue,
  '--chart-1': SELENA_BRAND.navy,
  '--chart-2': SELENA_BRAND.blue,
  '--chart-3': '#7C8FE8',
  '--chart-4': '#3F3F3D',
  '--chart-5': '#B9C3F2',
  '--destructive': '#A3241E',
  '--status-info-bg': '#EEF1FB',
  '--status-info-text': '#0D237D',
  '--status-info-border': '#C9D1F3',
  '--status-info-icon': '#2A4EEF',
  '--status-info-solid': '#0D237D',
  '--status-success-bg': '#EAF5F0',
  '--status-success-text': '#1E5B43',
  '--status-success-border': '#BFDCCD',
  '--status-success-icon': '#2E8B62',
  '--status-success-solid': '#23704F',
  '--status-warning-bg': '#FBF5E6',
  '--status-warning-text': '#6B4A0E',
  '--status-warning-border': '#EBD9A8',
  '--status-warning-icon': '#B7861F',
  '--status-warning-solid': '#8A6212',
  '--status-error-bg': '#FBEDEC',
  '--status-error-text': '#8A1F1B',
  '--status-error-border': '#EDC3C0',
  '--status-error-icon': '#C0392B',
  '--status-error-solid': '#A3241E',
  '--status-neutral-bg': SELENA_BRAND.surface,
  '--status-neutral-text': '#3F3F3D',
  '--status-neutral-border': SELENA_BRAND.border,
  '--status-neutral-icon': '#7A7A78',
  '--status-neutral-solid': '#3F3F3D',
}

export function selenaThemeTokens(dark: boolean): Record<string, string> {
  return dark ? { ...SHARED_TOKENS } : { ...SHARED_TOKENS, ...LIGHT_TOKENS }
}

function chamfer(size: string): string {
  return `polygon(${size} 0, 100% 0, 100% calc(100% - ${size}), calc(100% - ${size}) 100%, 0 100%, 0 ${size})`
}

const STEP_ARROW = '0.875rem'

const THEMED = `html[${SELENA_THEME_ATTRIBUTE}="on"]`

export function selenaThemeCss(): string {
  return [
    `${THEMED} a[href="/backend"]:has(> img[src^="/api/attachments/image/"]) > span { display: none; }`,
    `${THEMED} [data-selena-chamfer="lg"] { clip-path: ${chamfer('1rem')}; }`,
    `${THEMED} [data-selena-chamfer="sm"] { clip-path: ${chamfer('25%')}; }`,
    `${THEMED} [data-selena-chamfer="accent"] { clip-path: ${chamfer('0.5rem')}; background: var(--ring); }`,
    `${THEMED} [data-sidebar-scroll="true"] { padding-bottom: 5rem; }`,
    `${THEMED} [data-selena-steps] { gap: 0.25rem; }`,
    `${THEMED} [data-selena-step] { border-color: transparent; border-radius: 0; padding-right: ${STEP_ARROW}; }`,
    `${THEMED} [data-selena-step="first"] { clip-path: polygon(0 0, calc(100% - ${STEP_ARROW}) 0, 100% 50%, calc(100% - ${STEP_ARROW}) 100%, 0 100%); }`,
    `${THEMED} [data-selena-step="middle"] { clip-path: polygon(0 0, calc(100% - ${STEP_ARROW}) 0, 100% 50%, calc(100% - ${STEP_ARROW}) 100%, 0 100%, ${STEP_ARROW} 50%); padding-left: calc(${STEP_ARROW} + 0.5rem); }`,
    `${THEMED} [data-selena-step="last"] { clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%, ${STEP_ARROW} 50%); padding-left: calc(${STEP_ARROW} + 0.5rem); padding-right: 0.75rem; }`,
    `${THEMED} [data-slot="button"].bg-primary { border-radius: 0; clip-path: ${chamfer('0.5rem')}; }`,
    `${THEMED} [data-slot="button"].bg-primary:focus-visible { clip-path: none; border-radius: var(--radius); }`,
  ].join('\n')
}
