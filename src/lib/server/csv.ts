/**
 * A table program runs a cell that starts with one of these signs. With other settings it may also
 * split cells at semicolons, tabs and lines, so what stands after them is a start as well.
 */
const formula = /(^|[;\t\r\n])(?= *[=+\-@＝＋－＠])/g;
const cell = (value: string | number) =>
	typeof value === 'number'
		? String(value)
		: `"${value.replace(formula, "$1'").replaceAll('"', '""')}"`;

/** The mark at the start tells Excel that it is UTF-8. */
export const toCsvFile = (rows: readonly (readonly (string | number)[])[]): string =>
	`\uFEFF${rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('')}`;

/** `name` is made of handles, so it needs no quoting. */
export const csvResponse = (name: string, text: string) =>
	new Response(text, {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="${name}"`,
			'cache-control': 'no-store',
		},
	});
