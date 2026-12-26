/**
 * Agent text without the marks of `**bold**`, for display only: the agent is told to write plain
 * text and sometimes does not. A single `*` and a `**` without its pair stay.
 */
export const withoutBoldMarks = (text: string): string =>
  text.replaceAll(/\*\*(?=\S)(.+?)(?<=\S)\*\*/g, '$1');
