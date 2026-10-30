/** @type {import('tailwindcss').Config} */
// Every colour points at a CSS variable from src/theme/tokens.scss, so light and
// dark mode switch in one place and no hex codes are scattered through templates.
const v = (name) => `var(--ck-${name})`;

module.exports = {
  content: ['./src/**/*.{html,ts}'],
  // Tailwind's base reset would override Ionic component styles (PLAN.md).
  corePlugins: { preflight: false },
  theme: {
    // Type scale is fixed to four sizes and two weights (PLAN.md "UI design system").
    fontSize: {
      xs: ['12px', '16px'],
      sm: ['14px', '20px'],
      md: ['17px', '24px'],
      xl: ['28px', '36px'],
    },
    fontWeight: {
      medium: '500',
      bold: '700',
    },
    fontFamily: {
      sans: ['"Plus Jakarta Sans"', 'system-ui', 'sans-serif'],
      mono: ['"JetBrains Mono"', 'monospace'],
    },
    extend: {
      colors: {
        base: v('base'),
        surface: v('surface'),
        dock: v('dock'),
        accent: v('accent'),
        'accent-strong': v('accent-strong'),
        'accent-text': v('accent-text'),
        'accent-soft': v('accent-soft'),
        ink: v('text'),
        muted: v('text-muted'),
        subtle: v('text-subtle'),
        divider: v('divider'),
        line: v('border'),
        'line-strong': v('border-strong'),
        track: v('track'),
        segment: v('segment'),
        inset: v('inset'),
        'dock-muted': v('dock-muted'),
        pending: { DEFAULT: v('pending-fg'), bg: v('pending-bg'), badge: v('pending-badge') },
        added: { DEFAULT: v('added-fg'), bg: v('added-bg'), swipe: v('added-swipe') },
        personal: { DEFAULT: v('personal-fg'), bg: v('personal-bg') },
        alert: {
          DEFAULT: v('alert-fg'),
          bg: v('alert-bg'),
          sub: v('alert-sub'),
          icon: v('alert-icon'),
          'icon-bg': v('alert-icon-bg'),
          line: v('alert-border'),
          badge: v('alert-badge'),
          strong: v('alert-strong'),
        },
        food: { DEFAULT: v('food-fg'), bg: v('food-bg') },
        fuel: { DEFAULT: v('fuel-fg'), bg: v('fuel-bg') },
        pharmacy: { DEFAULT: v('pharmacy-fg'), bg: v('pharmacy-bg') },
        other: { DEFAULT: v('other-fg'), bg: v('other-bg') },
      },
      borderRadius: {
        card: '24px',
      },
      boxShadow: {
        card: v('shadow-card'),
        pill: v('shadow-pill'),
        primary: 'inset 0 1px 0 rgba(255,255,255,0.3), 0 8px 20px rgba(37,99,235,0.3)',
        fab: 'inset 0 1px 0 rgba(255,255,255,0.3), 0 8px 20px rgba(37,99,235,0.35)',
        dock: v('shadow-dock'),
      },
    },
  },
  plugins: [],
};
