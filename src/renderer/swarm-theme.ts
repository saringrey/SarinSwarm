import { defineTheme } from '@astryxdesign/core/theme'
import valley from './assets/forest-valley.webp'
import flowers from './assets/spring-flowers.webp'
import { ICON_STROKE } from './lib/icons'
import { bodyFonts, nightPalette, type Preferences } from './lib/preferences'
import { INTRO_MS } from './components/LaunchIntro'
import { readableInk } from './lib/theme'

export function swarmTheme(preferences: Preferences) {
  const twilight = preferences.splashNightMode
  const p = nightPalette(preferences)
  const surfaceTint = twilight ? '#20182f' : '#153226'
  const windowSurface = `color-mix(in srgb, ${p.surfaceColor} 96%, ${surfaceTint})`
  const controlScale = p.uiScale * (p.density === 'compact' ? 0.9 : 1)
  const spacing = Object.fromEntries(
    [0, 0.5, 1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(step => [
      `--spacing-${String(step).replace('.', '-')}`,
      `${step * 4 * controlScale}px`
    ])
  )

  return defineTheme({
    name: 'swarm',
    typography: {
      scale: { base: p.interfaceFontSize, ratio: 1.125 },
      body: bodyFonts[p.bodyFont],
      code: { family: 'ui-monospace', fallbacks: '"SF Mono", Menlo, monospace' }
    },
    radius: { base: p.radius, multiplier: 1 },
    motion: {
      ratio: 0.75,
      fast: p.reducedMotion ? 0 : 100 * p.animationSpeed,
      medium: p.reducedMotion ? 0 : 180 * p.animationSpeed,
      slow: p.reducedMotion ? 0 : 240 * p.animationSpeed
    },
    tokens: {
      ...spacing,
      '--size-element-sm': `${28 * controlScale}px`,
      '--size-element-md': `${32 * controlScale}px`,
      '--size-element-lg': `${36 * controlScale}px`,
      '--color-accent': p.accentColor,
      '--color-on-accent': readableInk(p.accentColor),
      '--color-accent-muted': `color-mix(in srgb, ${p.accentColor} 15%, transparent)`,
      // Accent-coloured text is lifted toward white so it stays readable on dark surfaces, as in the body themes.
      '--color-text-accent': `color-mix(in srgb, ${p.accentColor} 45%, white)`,
      '--color-icon-accent': p.accentColor,
      '--color-background-body': p.backgroundColor,
      '--color-background-surface': p.surfaceColor,
      '--color-background-card': `color-mix(in srgb, ${p.surfaceColor} 78%, white 4%)`,
      '--color-background-popover': windowSurface,
      '--color-background-muted': `color-mix(in srgb, ${p.surfaceColor} 84%, white 3%)`,
      '--color-text-primary': p.textColor,
      '--color-text-secondary': twilight ? '#bfbed8' : '#b6cbc4',
      '--color-text-disabled': '#5e6678',
      '--color-border': `rgba(255, 255, 255, ${p.borderContrast})`,
      '--color-border-emphasized': `rgba(255, 255, 255, ${Math.min(0.5,p.borderContrast * 2)})`,
      '--color-icon-primary': p.textColor,
      '--color-icon-secondary': twilight ? '#bfbed8' : '#b6cbc4'
    },
    localTokens: {
      '--image-spring-valley': `url("${valley}")`,
      '--image-spring-flowers': `url("${flowers}")`,
      '--size-spring-flowers': '136px',
      '--size-spring-flowers-header': '92px',
      '--opacity-spring-flowers': '.22',
      '--color-spring-forest': twilight ? '#0a0c1d' : '#06120d',
      '--color-spring-mint': p.accentColor,
      '--color-spring-sky': twilight ? '#9d96d8' : '#77b68f',
      '--color-spring-sun': twilight ? '#8a7fd0' : '#5fae7c',
      '--color-spring-glass': windowSurface,
      '--color-spring-well': `color-mix(in srgb, ${p.backgroundColor} 96%, ${surfaceTint})`,
      '--color-spring-line': twilight ? 'rgba(169, 159, 232, .20)' : 'rgba(141, 190, 160, .13)',
      '--color-spring-haze': twilight ? 'rgba(140, 126, 220, .14)' : 'rgba(100, 191, 135, .12)',
      '--size-spring-brand': '96px',
      '--size-spring-dialog-header': '100px',
      '--size-spring-icon': '40px',
      '--font-size-spring-heading': '28px',
      '--radius-spring-control': `${p.radius}px`,
      '--color-spring-control': `color-mix(in srgb, ${p.surfaceColor} ${p.controlOpacity}%, transparent)`,
      '--color-spring-field': `color-mix(in srgb, ${p.backgroundColor} 86%, transparent)`,
      '--color-spring-control-edge': twilight ? 'rgba(170, 160, 226, .22)' : 'rgba(151, 186, 162, .18)',
      '--gradient-spring-control': twilight ? 'linear-gradient(180deg, rgba(214, 206, 255, .045), transparent)' : 'linear-gradient(180deg, rgba(205, 242, 216, .035), transparent)',
      '--gradient-spring-field': twilight ? 'linear-gradient(160deg, rgba(166, 150, 236, .035), transparent 58%)' : 'linear-gradient(160deg, rgba(145, 211, 168, .025), transparent 58%)',
      '--shadow-spring-control': twilight ? 'inset 0 1px 0 rgba(220, 212, 255, .05), 0 2px 5px rgba(0, 0, 0, .22)' : 'inset 0 1px 0 rgba(208, 238, 217, .04), 0 2px 5px rgba(0, 0, 0, .16)',
      '--shadow-spring-field': 'inset 0 1px 2px rgba(0, 0, 0, .2)',
      '--filter-spring-control': `blur(${p.glassBlur}px) saturate(1.35)`,
      '--shadow-spring-hover': twilight ? 'inset 0 0 0 1px rgba(160, 146, 236, .3), 0 0 18px rgba(126, 108, 220, .16)' : 'inset 0 0 0 1px rgba(96, 183, 129, .24), 0 0 18px rgba(64, 167, 104, .13)',
      '--shadow-spring-focus': twilight ? '0 0 0 1px rgba(170, 156, 240, .66), 0 0 22px rgba(126, 108, 220, .18)' : '0 0 0 1px rgba(96, 183, 129, .62), 0 0 22px rgba(64, 167, 104, .15)',
      '--color-particle': twilight ? '#c9c2ff' : '#a8e9bc',
      '--layer-particles': '9999',
      '--opacity-botanical': String(p.flowerOpacity),
      '--color-ascii-ink': twilight ? '#b3aaf0' : '#99d9ac',
      '--size-ascii-cell': '4px',
      '--font-size-workspace-heading': 'clamp(22px, 2.4vw, 34px)',
      '--duration-spring-glint': `${12 * Math.max(p.animationSpeed, .1)}s`,
      '--animation-spring-light': p.reducedMotion || !p.setupAnimation ? 'none' : 'spring-light var(--duration-spring-glint) ease-in-out infinite alternate',

      '--size-splash-header': '64px',
      '--size-splash-panel': 'clamp(360px, 30vw, 420px)',
      '--size-splash-control': `${30 * p.uiScale}px`,
      '--font-size-splash-control': `${p.interfaceFontSize + 1}px`,
      '--font-size-splash-supporting': `${p.interfaceFontSize}px`,
      '--font-size-splash-heading': `${p.interfaceFontSize + 9}px`,
      '--spacing-splash-gutter': 'clamp(20px, 4vw, 64px)',
      '--spacing-splash-title': 'clamp(24px, 6vh, 72px)',
      '--font-family-splash': 'Baskerville, "Palatino Linotype", "Book Antiqua", serif',
      '--font-size-splash': 'clamp(64px, 7.6vw, 112px)',
      '--color-splash-ink': '#ffffff',
      '--color-splash-panel': 'rgb(0 0 0 / .1)',
      '--gradient-splash-panel': 'linear-gradient(150deg, rgba(255, 255, 255, .16), rgba(255, 255, 255, .04) 48%, rgba(255, 255, 255, .09))',
      '--animation-splash-open': p.reducedMotion || p.animationSpeed === 0 ? 'none' : `splash-open ${900 * p.animationSpeed}ms cubic-bezier(.7, 0, .2, 1) backwards`,
      '--animation-splash-row': p.reducedMotion || p.animationSpeed === 0 ? 'none' : `splash-row ${520 * p.animationSpeed}ms cubic-bezier(.16, 1, .3, 1) backwards`,
      '--duration-splash-row-base': `${420 * p.animationSpeed}ms`,
      '--duration-splash-row-step': `${55 * p.animationSpeed}ms`,
      '--duration-launch-intro': `${INTRO_MS * p.animationSpeed}ms`,
      '--shadow-splash-glass': 'inset 0 1px 0 rgba(255, 255, 255, .32), inset 0 -1px 0 rgba(255, 255, 255, .06), 0 24px 60px rgba(0, 0, 0, .22)',
      '--color-splash-border': 'rgba(255, 255, 255, .24)',
      '--color-splash-action': 'color-mix(in srgb, var(--color-wordmark-ink) 9%, var(--color-spring-control))',
      '--color-splash-action-hover': 'color-mix(in srgb, var(--color-wordmark-ink) 17%, var(--color-spring-control))',
      '--color-splash-primary': 'color-mix(in srgb, var(--color-wordmark-ink) 88%, var(--color-spring-forest))',
      '--gradient-splash-sheen': 'linear-gradient(105deg, transparent 25%, color-mix(in srgb, var(--color-wordmark-ink) 18%, transparent), transparent 75%)',
      '--shadow-splash-action': `inset 0 1px 0 color-mix(in srgb, var(--color-wordmark-ink) 14%, transparent), 0 3px 9px ${twilight ? 'rgba(8, 6, 24, .3)' : 'rgba(6, 24, 13, .14)'}`,
      '--shadow-splash-action-hover': `inset 0 1px 0 color-mix(in srgb, var(--color-wordmark-ink) 24%, transparent), 0 6px 20px ${twilight ? 'rgba(8, 6, 24, .4)' : 'rgba(6, 24, 13, .2)'}, 0 0 22px color-mix(in srgb, var(--color-wordmark-ink) 13%, transparent)`,
      '--distance-splash-hover': '-2px',
      '--scale-splash-press': '.975',
      '--color-swarm-glow': twilight ? '#b8b3ff' : '#a8f5bf',
      '--color-swarm-glow-deep': twilight ? '#12112a' : '#0b1f12',
      '--color-splash-shade': 'color-mix(in srgb, var(--color-spring-forest) 28%, transparent)',
      '--radius-splash-panel': `${p.panelRadius}px`,
      '--size-splash-blur': `${p.glassBlur}px`,
      '--opacity-splash-dither': String(p.splashDitherStrength),
      '--saturation-splash-glass': '1.8',
      '--filter-splash-clarity': 'contrast(1.035) saturate(1.06)',
      '--shadow-splash-panel': twilight ? '0 20px 80px rgba(4, 3, 16, 0.42)' : '0 20px 80px rgba(5, 20, 25, 0.22)',
      '--shadow-splash-type': '0 2px 24px rgba(6, 26, 44, 0.24)',
      '--size-wordmark-art': 'min(100%, 66vh)',
      '--font-size-wordmark-glyph': '100px',
      '--color-wordmark-ink': p.inkColor,
      '--color-wordmark-diamond': twilight ? 'rgba(186, 172, 255, .6)' : 'rgba(178, 203, 132, .7)',
      '--color-wordmark-intersection': twilight ? '#3e3272' : '#496435',
      '--duration-wordmark-orbit': `${28 * Math.max(p.animationSpeed, .1)}s`,
      '--duration-wordmark-scroll': `${3.6 / Math.max(p.animationSpeed, .1)}s`,
      '--distance-wordmark-scroll': '-62px',
      '--swarm-project-rail': '220px',
      '--swarm-info-rail': '260px',
      '--swarm-icon-rail': `${48 * p.uiScale}px`,
      '--swarm-header-height': `${38 * p.uiScale}px`,
      '--swarm-toolbar-height': `${30 * controlScale}px`,
      '--swarm-composer-width': '880px',
      '--swarm-icon-stroke': `${ICON_STROKE}`,
      '--accent': p.accentColor,
      '--swarm-shader-opacity': p.shaderEnabled ? String(p.shaderIntensity * 0.72) : '0',
      '--swarm-dither-opacity': p.dithering ? String(p.ditherStrength) : '0',
      '--swarm-motion-speed': String(p.reducedMotion ? 0 : p.animationSpeed),
      '--radius': '10px',
      '--radius-lg': '14px'
    }
  })
}
