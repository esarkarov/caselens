/**
 * The product's logo: a margin and lines of a file. No marker colour: it is not a call to look.
 * The lines take the colour of the text; `margin` is the fill of the margin.
 */
export const Logo = ({ margin }: Readonly<{ margin: string }>) => (
  <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" className="shrink-0">
    <path d="M3 3h5v18H3z" className={margin} />
    <path
      d="M11 4h10M11 9.3h10M11 14.6h7M11 20h4"
      className="stroke-current"
      strokeWidth="2.4"
      fill="none"
    />
  </svg>
);
