import type { ReportPage } from './import-types.ts';

const PAGE_SIZE = 25;

export function pageOf<Row>(
	all: number,
	found: readonly Row[],
	query: URLSearchParams,
): ReportPage<Row> {
	const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
	const wanted = Math.floor(Number(query.get('page'))) || 1;
	const page = Math.min(Math.max(1, wanted), pages);
	const rows = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
	return { rows, total: found.length, all, page, pages, size: PAGE_SIZE };
}

/** Whether one of the values has the words of the search. */
export const searched = (query: URLSearchParams) => {
	const text = (query.get('search') ?? '').trim().toLowerCase();
	return (...values: (string | undefined)[]) =>
		values.some((value) => value?.toLowerCase().includes(text));
};
