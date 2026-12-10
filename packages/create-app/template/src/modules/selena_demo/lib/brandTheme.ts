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
}

export function selenaThemeTokens(dark: boolean): Record<string, string> {
  return dark ? { ...SHARED_TOKENS } : { ...SHARED_TOKENS, ...LIGHT_TOKENS }
}

function chamfer(size: string): string {
  return `polygon(${size} 0, 100% 0, 100% calc(100% - ${size}), calc(100% - ${size}) 100%, 0 100%, 0 ${size})`
}

const THEMED = `html[${SELENA_THEME_ATTRIBUTE}="on"]`

export function selenaThemeCss(): string {
  return [
    `${THEMED} a[href="/backend"]:has(> img[src^="/api/attachments/image/"]) > span { display: none; }`,
    `${THEMED} [data-selena-chamfer="lg"] { clip-path: ${chamfer('1rem')}; }`,
    `${THEMED} [data-selena-chamfer="sm"] { clip-path: ${chamfer('25%')}; }`,
    `${THEMED} [data-selena-chamfer="accent"] { clip-path: ${chamfer('0.5rem')}; background: var(--ring); }`,
    `${THEMED} [data-slot="button"].bg-primary { border-radius: 0; clip-path: ${chamfer('0.5rem')}; }`,
    `${THEMED} [data-slot="button"].bg-primary:focus-visible { clip-path: none; border-radius: var(--radius); }`,
  ].join('\n')
}
