import clsx from 'clsx'

/**
 * Streamline's mark: an S drawn as one stream, cool blue above and warm orange below
 * (air in, heat out), on a dark tile. resources/icon/streamline.svg is the same drawing
 * for the tray and the Windows app icon; keep the two in step.
 */
export const S_PATH =
  'M33.5 15.2C30.8 12.6 26.9 11.6 23 12.1 17.6 12.8 14.6 16.2 15.3 19.6 16 23 20.2 23.6 24 24.2 27.9 24.8 32.2 25.6 32.8 29.2 33.4 32.8 30.3 35.6 25 36 21 36.3 17 35.2 14.4 32.6'

export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg className={clsx('logo', className)} width={size} height={size} viewBox="0 0 48 48" aria-hidden>
      <defs>
        <clipPath id="logo-top">
          <rect x="0" y="0" width="48" height="24" />
        </clipPath>
        <clipPath id="logo-bottom">
          <rect x="0" y="24" width="48" height="24" />
        </clipPath>
      </defs>
      <rect className="logo__tile" x="1" y="1" width="46" height="46" rx="12" />
      <path className="logo__cool" d={S_PATH} clipPath="url(#logo-top)" />
      <path className="logo__warm" d={S_PATH} clipPath="url(#logo-bottom)" />
    </svg>
  )
}
