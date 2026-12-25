import type { RawField } from './blueprint-draft.ts';
import type { ConditionAction } from './conditions.ts';
import type { Width } from './field-types.ts';

/**
 * Fields of public forms. They have the settings of blueprint fields, but only the types that a
 * visitor can fill in. Shared by the server and the form builder.
 */

const common = [
	'id',
	'type',
	'handle',
	'label',
	'instructions',
	'required',
	'width',
	'conditions',
	'error',
];
const type = (label: string, width: Width, ...settings: string[]) => ({
	label,
	width,
	settings: new Set([...common, ...settings]) as ReadonlySet<string>,
});

/** In the order of the Add field dialog. */
export const formTypes = {
	text: type('Text', 100, 'placeholder', 'min_length', 'max_length', 'format'),
	email: type('Email', 100, 'placeholder', 'max_length'),
	textarea: type('Textarea', 100, 'placeholder', 'min_length', 'max_length', 'rows'),
	number: type('Number', 100, 'placeholder', 'integer', 'min', 'max', 'step'),
	toggle: type('Toggle', 100),
	select: type('Select', 100, 'placeholder', 'options', 'multiple', 'min', 'max'),
	radio: type('Radio', 100, 'options'),
	checkboxes: type('Checkboxes', 100, 'options', 'min', 'max'),
	consent: type('Consent', 100),
};
export type FormFieldType = keyof typeof formTypes;
export const formTypeNames = Object.keys(formTypes) as FormFieldType[];
export const isFormType = (name: string): name is FormFieldType => Object.hasOwn(formTypes, name);

/** `lock` is not here: a visitor cannot do anything with a closed field. */
export const formActions = [
	'show',
	'hide',
	'require',
] as const satisfies readonly ConditionAction[];

export interface FormField extends RawField {
	/** Answers are kept by it, so it stays when the label, the handle or the place change. */
	id: string;
}

export const formIdPattern = /^[a-z0-9]{12}$/;
/** For a form or for a field. */
export const newFormId = (): string =>
	Array.from(crypto.getRandomValues(new Uint8Array(6)), (byte) =>
		byte.toString(16).padStart(2, '0'),
	).join('');

/** In the address that a form is sent to. The value is the id of the form. */
export const FORM_PARAM = 'snaga-form';
/** In the address of the page that says that the form was sent. */
export const SENT_PARAM = 'snaga-sent';
/** Names of inputs that are no fields. A field is named by its id, which has no dash. */
export const REQUEST_INPUT = 'snaga-request';
export const NEXT_INPUT = 'snaga-next';
/** People do not see it, so only a program fills it in. */
export const TRAP_INPUT = 'snaga-website';

export interface FormSettings {
	notifications: {
		enabled: boolean;
		recipients: string[];
		/** Id of the Email field whose answer gets the reply. */
		reply_to?: string | undefined;
		/** Can have `{form}` and `{number}` in it. Undefined: `defaultSubject`. */
		subject?: string | undefined;
	};
	spam: {
		/** What fills in the field that people do not see waits for a check. */
		honeypot: boolean;
		rate_limit: boolean;
		/** From one sender. Kept while the limit is off. */
		per_minute: number;
	};
	/** Undefined: kept until somebody deletes it. */
	retention: {
		submissions_months?: number | undefined;
		spam_days?: number | undefined;
	};
}
export const newSettings = (): FormSettings => ({
	notifications: { enabled: false, recipients: [] },
	spam: { honeypot: true, rate_limit: true, per_minute: 5 },
	retention: {},
});

export const defaultSubject = 'New submission in {form}';
/** Without answers: letters go through servers of others and stay in mailboxes. */
export const subjectParts = ['form', 'number'] as const;
export const fillSubject = (
	subject: string | undefined,
	parts: Record<(typeof subjectParts)[number], string>,
): string =>
	(subject || defaultSubject).replace(
		/\{(form|number)\}/g,
		(_, name: 'form' | 'number') => parts[name],
	);

/** From one line of addresses with commas. The same address twice is one recipient. */
export function parseRecipients(text: string): string[] {
	return uniqueRecipients(text.split(/[,;\s]+/).filter(Boolean));
}
export function uniqueRecipients(addresses: readonly string[]): string[] {
	const seen = new Map(addresses.toReversed().map((one) => [one.toLowerCase(), one]));
	return [...new Set(addresses.map((one) => one.toLowerCase()))].map((key) => seen.get(key)!);
}

/** What came before this moment is older than the period. Negative periods lead forward. */
export function periodBefore(
	period: { months: number } | { days: number },
	from: Date | string | number = Date.now(),
): Date {
	const date = new Date(from);
	if ('days' in period) {
		date.setUTCDate(date.getUTCDate() - period.days);
		return date;
	}
	const day = date.getUTCDate();
	date.setUTCDate(1);
	date.setUTCMonth(date.getUTCMonth() - period.months);
	// A month before 31 March is the last day of February.
	const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
	date.setUTCDate(Math.min(day, last));
	return date;
}
/** Undefined: nothing is deleted by its age. */
export function periodsOf({ retention }: FormSettings) {
	const { submissions_months: months, spam_days: days } = retention;
	return {
		new: months === undefined ? undefined : { months },
		spam: days === undefined ? undefined : { days },
	};
}

export const widthOfField = ({ type, width }: RawField): Width =>
	width ?? (isFormType(type) ? formTypes[type].width : 100);

/** The field of a blueprint that shows and checks the same value. */
export function asRaw({ id: _, ...field }: FormField): RawField {
	if (field.type === 'email') return { ...field, type: 'text', format: 'email' };
	if (field.type === 'consent') return { ...field, type: 'toggle' };
	return field;
}

/** These are answered only when they are on. */
export const isTick = ({ type }: { type: string }) => type === 'toggle' || type === 'consent';
