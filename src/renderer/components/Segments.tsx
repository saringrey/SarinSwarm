import type { CSSProperties } from 'react'
import Button from './ui/code-button'

// One track with a lit indicator that slides to the chosen option. Options
// share the width equally, so the indicator's position is pure CSS arithmetic.
export default function Segments<T extends string | number>({
  label,
  options,
  value,
  onChange
}: {
  label: string
  /** `name` is the accessible name when the visible label is abbreviated. */
  options: { value: T; label: string; name?: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const index = options.findIndex(option => option.value === value)
  return (
    <div
      data-splash-segment
      role="group"
      aria-label={label}
      style={{ '--segment-count': options.length, '--segment-index': Math.max(index, 0) } as CSSProperties}
    >
      {index >= 0 && <span data-segment-indicator aria-hidden="true" />}
      {options.map(option => (
        <Button
          key={option.value}
          label={option.label}
          aria-label={option.name}
          size="md"
          variant="ghost"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        />
      ))}
    </div>
  )
}
