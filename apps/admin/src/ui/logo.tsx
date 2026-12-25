import {
  across,
  BAG,
  BRANDS,
  LOGO_BOX,
  MARKS,
  WORDS,
  type Brand,
  type Shape,
} from '@kiosk/design-tokens/logo';

const [, TOP, , H] = LOGO_BOX;
const draw = (shapes: readonly Shape[], color: string) =>
  shapes.map(({ d, stroke }) => (
    <path
      key={d}
      d={d}
      {...(stroke
        ? {
            stroke: color,
            strokeWidth: stroke,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            fill: 'none',
          }
        : { fill: color })}
    />
  ));

/**
 * The console's logo, or KIOSK's own on the public pages: the bag, KIOSK, and the word under it. The words take the text's
 * colour. On navy the bag is light, because its own navy would vanish.
 */
export function Logo({
  height = 32,
  brand = 'admin',
  onDark = false,
}: {
  height?: number;
  brand?: Brand;
  onDark?: boolean;
}) {
  const { name, word } = BRANDS[brand];
  const [bag, symbol] = onDark ? ['#fffdf7', '#263b80'] : [BRANDS[brand].bag, BRANDS[brand].symbol];
  const [left, width] = across(brand);
  const { behind, symbol: on, detail = [] } = MARKS[brand];
  const { width: words, path } = WORDS.KIOSK;
  return (
    <svg
      role="img"
      aria-label={name}
      viewBox={`0 0 ${width + 56 + words} ${H}`}
      height={height}
      width={(height * (width + 56 + words)) / H}
    >
      <g transform={`translate(${-left} ${-TOP})`}>
        {draw([...behind, ...BAG], bag)}
        {draw(on, symbol)}
        {draw(detail, bag)}
      </g>
      <g fill="currentColor" transform={`translate(${width + 56} ${word ? 188 : 225})`}>
        <path d={path} />
        {word && <path d={WORDS[word].path} transform="translate(4 86) scale(1.25)" />}
      </g>
    </svg>
  );
}
