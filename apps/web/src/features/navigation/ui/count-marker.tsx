/**
 * The marker: a person must look (design system section 1, rule 2). The number is drawn here; the
 * link or button around it says it in words. In the rail it stays, smaller, on the icon.
 */
export function CountMarker({ count }: Readonly<{ count: string }>) {
  return (
    <span
      aria-hidden="true"
      className="ml-auto min-w-5 rounded-control bg-mark px-1 text-center text-detail leading-5 font-bold text-markink rail:absolute rail:top-0.5 rail:right-0.5 rail:ml-0 rail:min-w-4 rail:leading-4"
    >
      {count}
    </span>
  );
}
