import type { SVGProps } from 'react'

/** Three nested orbits and the price point at their outer edge. */
export default function AtlasMark({ size = 34, ...props }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true" {...props}>
      <g stroke="currentColor" strokeWidth="2.35" transform="rotate(-33 20 20)">
        <ellipse cx="20" cy="13.5" rx="16.7" ry="7.3" />
        <ellipse cx="20" cy="20" rx="16.7" ry="7.3" />
        <ellipse cx="20" cy="26.5" rx="16.7" ry="7.3" />
      </g>
      <circle cx="33.8" cy="29" r="2.7" fill="currentColor" />
    </svg>
  )
}
