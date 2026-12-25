import clsx from 'clsx'

/**
 * Streamline's mark: a slanted, chamfered S in a red-to-orange gradient on a tile with cut
 * corners (a gaming-hardware look). resources/icon/streamline.svg is the same drawing for the
 * tray and the Windows app icon; keep the two in step.
 */
export const S_POINTS = '16,10 36,10 36,18 30,18 30,16 18,16 18,21 36,21 36,34 32,38 12,38 12,30 18,30 18,32 30,32 30,27 12,27 12,14'
export const TILE_PATH = 'M9 1H47V39L39 47H1V9Z'

export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg className={clsx('logo', className)} width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <defs>
        <linearGradient id="logo-fill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className="logo__stop-a" />
          <stop offset="1" className="logo__stop-b" />
        </linearGradient>
      </defs>
      <path className="logo__tile" d={TILE_PATH} />
      <polygon
        fill="url(#logo-fill)"
        transform="translate(24 24) skewX(-12) translate(-24 -24)"
        points={S_POINTS}
      />
    </svg>
  )
}
