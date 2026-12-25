import type { FormField } from '../../form-fields.ts';
import { answerText, type FieldLabels } from '../../submission-text.ts';
import type { Submission } from './submissions.ts';

/**
 * A table program runs a cell that starts with one of these signs. With other settings it may also
 * split cells at semicolons, tabs and lines, so what stands after them is a start as well.
 */
const formula = /(^|[;\t\r\n])(?= *[=+\-@＝＋－＠])/g;
const cell = (value: string | number) =>
	typeof value === 'number'
		? String(value)
		: `"${value.replace(formula, "$1'").replaceAll('"', '""')}"`;

/** Fields of the form now, then those that are left only in the submissions. */
function columnsOf(fields: readonly FormField[], submissions: readonly Submission[]) {
	const labels = new Map(fields.map(({ id, label, handle }) => [id, String(label || handle)]));
	for (const { answers } of submissions) {
		for (const { id, label } of answers) {
			if (!labels.has(id)) labels.set(id, `${label} (removed)`);
		}
	}
	return [...labels];
}

/** The whole file at once: a mistake in one submission leaves no half of it. */
export function toCsv(
	fields: readonly FormField[],
	options: FieldLabels,
	submissions: readonly Submission[],
): string {
	const columns = columnsOf(fields, submissions);
	const head = ['Submission', 'Received', 'Status', 'Language', 'Page'];
	const rows = submissions.map(({ number, submitted, status, locale, page, answers }) => {
		const byId = new Map(answers.map((answer) => [answer.id, answer]));
		return [
			number,
			submitted,
			status === 'spam' ? 'Spam' : 'Inbox',
			locale,
			page,
			...columns.map(([id]) => {
				const answer = byId.get(id);
				if (!answer) return '';
				return typeof answer.value === 'number' ? answer.value : answerText(answer, options);
			}),
		];
	});
	// The mark tells Excel that it is UTF-8.
	return `\uFEFF${[[...head, ...columns.map(([, label]) => label)], ...rows]
		.map((row) => `${row.map(cell).join(',')}\r\n`)
		.join('')}`;
}
