/** The layout of one request, shared by the card, its panel and the skeleton, so that nothing jumps. */
export const REQUEST_FRAME = '@container/request py-8.5 text-body';
export const REQUEST_COLUMNS =
  'grid gap-x-11 gap-y-5 @min-[860px]/request:grid-cols-[minmax(0,1fr)_276px]';
/** Where the decision panel stands in a request. */
export const DECISION_PANEL_PLACE =
  'self-start text-side-pane max-lg:self-stretch @min-[600px]/request:ml-31 @min-[860px]/request:ml-0';
