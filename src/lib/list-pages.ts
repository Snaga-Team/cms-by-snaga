/** Of the address: `?page=2`. */
export const PAGE_PARAM = 'page';
/** Texts of the links while nobody has written others. */
export const pageTexts = { previous: 'Previous', next: 'Next', page_name: 'Page' } as const;

/** Of the address: `?q=word`. */
export const QUERY_PARAM = 'q';
/** What a list of search results says in the place of the cards. */
export const searchTexts = {
	search_prompt: 'Type a word to search.',
	search_empty: 'Nothing was found.',
	search_preparing: 'The search is being prepared. Try again in a minute.',
	search_limited: 'Too many searches. Try again in a minute.',
} as const;
/** Texts of a list. Everything else in it is a rule. */
export const listTexts = { ...pageTexts, ...searchTexts };

/** The number on the link, or undefined for a gap. */
export function numbersOf(current: number, total: number): (number | undefined)[] {
	const shown = [1, current - 1, current, current + 1, total].filter(
		(one, index, all) => one >= 1 && one <= total && all.indexOf(one) === index,
	);
	return shown.flatMap((one, index) => {
		const before = shown[index - 1] ?? 0;
		// A gap takes as much room as the one number that it would hide.
		const between = one - before === 2 ? [one - 1] : one - before > 2 ? [undefined] : [];
		return [...between, one];
	});
}
