const ROWS = ['a', 'b', 'c', 'd', 'e', 'f'];

/**
 * Still bars in the place of rows that are being read. The sentence that says so stands before
 * them, for everyone: a screen reader does not hear the bars.
 */
export const LoadingRows = () => (
  <div aria-hidden="true" className="flex flex-col">
    <div className="border-b-2 border-ink min-[760px]:h-9" />
    {ROWS.map((row) => (
      <div
        key={row}
        className="flex h-[7.25rem] flex-col justify-center gap-3 border-b border-line min-[760px]:h-15 min-[760px]:flex-row min-[760px]:items-center min-[760px]:justify-start min-[760px]:gap-6 min-[760px]:px-3"
      >
        <span className="h-3.5 w-16 bg-line" />
        <span className="h-4 w-3/4 bg-line min-[760px]:w-1/2" />
        <span className="h-3.5 w-1/2 bg-line min-[760px]:w-1/5" />
      </div>
    ))}
  </div>
);
