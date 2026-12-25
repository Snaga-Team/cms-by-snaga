import type { FormField } from './form-fields.ts';
import type { Answer } from './server/forms/submissions.ts';

/** Labels of options by the id of the field and the value. */
export type FieldLabels = ReadonlyMap<string, ReadonlyMap<string, string>>;

export const labelsOf = (fields: readonly FormField[]): FieldLabels =>
	new Map(
		fields.map(({ id, options }) => [
			id,
			new Map(
				((options ?? []) as { value: string; label?: string }[]).map(({ value, label }) => [
					value,
					label || value,
				]),
			),
		]),
	);

/** An option that is no longer in the form is shown by its value. */
export function answerText(
	{ id, value }: Pick<Answer, 'id' | 'value'>,
	labels: FieldLabels,
): string {
	const name = (one: unknown) => labels.get(id)?.get(String(one)) ?? String(one);
	if (typeof value === 'boolean') return value ? 'Yes' : 'No';
	return Array.isArray(value) ? value.map(name).join(', ') : name(value);
}

const isFilled = ({ value }: Answer) => typeof value === 'string' && value.trim() !== '';

/** The address of the person who sent it. */
export function addressOf(answers: readonly Answer[]): string | undefined {
	const texts = answers.filter(isFilled);
	const found =
		texts.find(({ type }) => type === 'email') ??
		// A text field can also ask for an address.
		texts.find(
			({ type, value }) =>
				type === 'text' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value).trim()),
		);
	return found && String(found.value).trim();
}

interface Typed {
	id: string;
	type: string;
}
/** What names a submission in a list, and what it is about. Works for fields and for answers. */
export function mainOf<T extends Typed>(fields: readonly T[]): { name?: T; subject?: T } {
	const name =
		fields.find(({ type }) => type === 'text') ?? fields.find(({ type }) => type === 'email');
	const rest = fields.filter((field) => field !== name);
	const subject =
		rest.find(({ type }) => type === 'select' || type === 'radio') ??
		rest.find(({ type }) => type === 'text') ??
		rest.find(({ type }) => type === 'email');
	return { ...(name && { name }), ...(subject && { subject }) };
}
