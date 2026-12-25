/** The same drawing as packages/ui/assets/logo.svg. */
const Mark = ({
  height,
  bag = '#ff8a0c',
  cart = '#fff',
}: {
  height: number;
  bag?: string;
  cart?: string;
}) => (
  <svg viewBox="5 18 370 302" height={height} width={height * 1.225} aria-hidden>
    <g stroke={bag} strokeWidth="23" strokeLinecap="round" fill="none">
      <path d="M76 139H150M47 195H140M17 249H120" />
    </g>
    <path
      d="M189 100V86a61.5 61.5 0 0 1 123 0V100"
      transform="translate(0 7)"
      stroke={bag}
      strokeWidth="27"
      fill="none"
    />
    <path
      fill={bag}
      d="M157 88H352a23 23 0 0 1 23 23V297a23 23 0 0 1-23 23H92A22 22 0 0 1 71 291L134 105A24 24 0 0 1 157 88Z"
    />
    <g stroke={cart} strokeWidth="14" strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path d="M172 163H192L213 240H295L308 187H199" />
    </g>
    <circle cx="218" cy="269" r="14.5" fill={cart} />
    <circle cx="280" cy="269" r="14.5" fill={cart} />
  </svg>
);
/** The bag and the name. Its colour is the text's. */
export const Logo = ({ height = 32 }: { height?: number }) => (
  <span className="inline-flex items-center gap-2 font-head font-black" style={{ fontSize: height * 0.75 }}>
    <Mark height={height} />
    <span className="leading-none">KIOSK</span>
  </span>
);
