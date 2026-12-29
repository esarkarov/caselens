const STEP = 'step';

/** The id of the step an address names, or null. */
export const stepIn = (search: Pick<URLSearchParams, 'get'>): string | null => search.get(STEP);

export const stepAddress = (id: string): string =>
  `?${new URLSearchParams({ [STEP]: id }).toString()}`;
