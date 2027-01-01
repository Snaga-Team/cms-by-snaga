import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import {
	assetIdPattern,
	assetProblem,
	assetUses,
	isImage,
	type AssetUse,
} from '../../asset-types.ts';
import {
	compositionErrors,
	compositionProblem,
	newErrors,
	type CompositionNode,
} from '../../composition.ts';
import { statesOf } from '../../conditions.ts';
import {
	entryIdPattern,
	entryIds,
	formIds,
	kindOfLink,
	linkIn,
	urlProblem,
	userIds,
	collectionPattern,
	type CollectionUse,
	type EntryUse,
	type FormUse,
	type LinkUse,
	type UserUse,
} from '../../relations.ts';
import { formIdPattern } from '../../form-fields.ts';
import { matchesPattern } from './pattern.ts';
import {
	extraFeatures,
	imagesIn,
	isBlankText,
	isRichText,
	richTextFeatures,
	richTextProblem,
	textOf,
} from '../../rich-text.ts';
import { formInside, isStructure, isValues, startValue, valuesInside } from '../../structure.ts';
import { termIdPattern, termIds, type TermUse } from '../../taxonomy.ts';
import type { Asset } from '../assets/asset-schemas.ts';
import type { Term } from '../taxonomies/taxonomies.ts';
import { styleErrors } from '../styles/styles.ts';
import type { FieldError } from '../../field-types.ts';
import {
	type Blueprint,
	type Field,
	type Form,
	colorPattern,
	dateTimeSchema,
	placeCropSchema,
	timeSchema,
} from './blueprint-schema.ts';

export const isEmpty = (value: unknown): boolean =>
	value === undefined ||
	value === null ||
	(typeof value === 'string' && value.trim() === '') ||
	(Array.isArray(value) && value.length === 0) ||
	(isRichText(value)
		? isBlankText(value)
		: // A group with nothing in it. A row of a repeater counts even when it is empty.
			isValues(value) && Object.values(value).every(isEmpty));

/** What data refers to. One that is not here is gone. */
export interface Mentioned {
	files: ReadonlyMap<string, Asset>;
	terms: ReadonlyMap<string, Term>;
	/** Entries that exist in some locale. */
	entries?: ReadonlySet<string>;
	/** Ids of forms. */
	forms?: ReadonlySet<string>;
}

/** A missing thing is left out on the site, so it stops only a field that needs it. */
function countError(
	{
		label,
		min = 1,
		max = Infinity,
		required,
	}: { label: string; required: boolean; min?: number | undefined; max?: number | undefined },
	chosen: number,
	known: number,
	thing: string,
	lost: string,
): string | undefined {
	const things = (amount: number) =>
		`${amount} ${amount === 1 ? thing : thing === 'entry' ? 'entries' : `${thing}s`}`;
	if (chosen > max) return `${label} takes at most ${things(max)}`;
	if (known < min && (required || chosen < min)) {
		return known < chosen
			? `${label} has ${/^[aeiou]/.test(thing) ? 'an' : 'a'} ${thing} that ${lost}`
			: `${label} needs at least ${things(min)}`;
	}
	return undefined;
}

function assetsError(
	field: Extract<Field, { type: 'assets' }>,
	value: unknown,
	files: ReadonlyMap<string, Asset>,
): string | undefined {
	const uses = assetUses(value);
	const known = uses.flatMap(({ asset }) => files.get(asset) ?? []);
	for (const file of known) {
		const problem = assetProblem(field, file);
		if (problem) return `${field.label}: ${file.name} ${problem}`;
	}
	return countError(field, uses.length, known.length, 'file', 'is no longer in the library');
}

function termsError(
	field: Extract<Field, { type: 'taxonomy' }>,
	value: unknown,
	terms: ReadonlyMap<string, Term>,
): string | undefined {
	const ids = termIds(value);
	const known = ids.flatMap((id) => terms.get(id) ?? []);
	if (known.some(({ taxonomy }) => taxonomy !== field.taxonomy)) {
		return `${field.label} has a term of another taxonomy`;
	}
	return countError(field, ids.length, known.length, 'term', 'no longer exists');
}

export function typeError(field: Field, value: unknown): string | undefined {
	const { label } = field;
	const fits = (schema: z.ZodType, message: string) =>
		schema.safeParse(value).success ? undefined : `${label} ${message}`;
	const texts = z.array(z.string());
	switch (field.type) {
		case 'text':
		case 'textarea':
		case 'radio':
		case 'code':
		case 'json':
			return fits(z.string(), 'must be text');
		case 'select':
			return field.multiple
				? fits(texts, 'must be a list of options')
				: fits(z.string(), 'must be text');
		case 'checkboxes':
			return fits(texts, 'must be a list of options');
		case 'rich_text': {
			const problem = richTextProblem(value);
			return problem && `${label} ${problem}`;
		}
		case 'number':
			return fits(z.number(), 'must be a number');
		case 'toggle':
			return fits(z.boolean(), 'must be on or off');
		case 'date':
			return fits(z.iso.date(), 'must be a real date in the form YYYY-MM-DD');
		case 'time':
			return fits(timeSchema, 'must be a time in the form HH:MM');
		case 'datetime':
			return fits(dateTimeSchema, 'must be a date and time in the form YYYY-MM-DDTHH:MM');
		case 'assets':
			return fits(assetsSchema, 'must be a list of files');
		case 'taxonomy':
		case 'collection_terms':
			return fits(termsSchema, 'must be a list of terms');
		case 'entries':
			return fits(entriesSchema, 'must be a list of entries');
		case 'users':
			return fits(usersSchema, 'must be a list of people');
		case 'forms':
			return fits(formUsesSchema, 'must be a list of forms');
		case 'link':
			return fits(linkSchema, 'must be one link');
		case 'menu':
			return fits(z.string().regex(/^[a-z][a-z0-9_]*$/), 'must be the handle of a menu');
		case 'collection':
			return fits(collectionUseSchema, 'must be one collection');
		case 'color':
			return fits(z.string().regex(colorPattern), 'must be a color such as #c0471a');
		case 'group':
			return isValues(value) ? undefined : `${label} must be a group of fields`;
		case 'repeater':
			return fits(z.array(z.custom(isValues)), 'must be a list of rows');
		case 'visual_editor': {
			const problem = compositionProblem(value);
			return problem && `${label} ${problem}`;
		}
		// Nobody could fix it in the form, or there is nothing to fill in.
		case 'unsupported':
		case 'instructions':
		case 'divider':
			return undefined;
	}
}

const plural = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? '' : 's'}`;

function lengthError(
	label: string,
	text: string,
	{ min_length = 0, max_length = Infinity }: { min_length?: number; max_length?: number },
): string | undefined {
	// As people count: one emoji is one character.
	const { length } = [...text];
	if (length < min_length) return `${label} needs at least ${plural(min_length, 'character')}`;
	if (length > max_length) return `${label} takes at most ${plural(max_length, 'character')}`;
	return undefined;
}

const isWebAddress = (text: string) =>
	z.url({ protocol: /^https?$/, hostname: z.regexes.domain }).safeParse(text).success;

function textError(field: Extract<Field, { type: 'text' }>, text: string): string | undefined {
	const { label, format, pattern } = field;
	if (format === 'email' && !z.email().safeParse(text).success) {
		return `${label} is not an email address`;
	}
	if (format === 'url' && !isWebAddress(text)) return `${label} is not a web address`;
	if (format === 'phone' && !/^\+?(?=(?:\D*\d){5})[\d\s().-]+$/.test(text)) {
		return `${label} is not a phone number`;
	}
	const wrongLength = lengthError(label, text, field);
	if (wrongLength || !pattern) return wrongLength;
	const matches = matchesPattern(pattern, text);
	if (matches === undefined) {
		return `${label} could not be checked: its regular expression takes too long`;
	}
	return matches ? undefined : `${label} does not have the right form`;
}

function numberError(
	{
		label,
		integer,
		min = -Infinity,
		max = Infinity,
		precision,
	}: Extract<Field, { type: 'number' }>,
	value: number,
): string | undefined {
	if (integer && !Number.isInteger(value)) return `${label} must be a whole number`;
	if (value < min) return `${label} must be ${min} or more`;
	if (value > max) return `${label} must be ${max} or less`;
	if (precision !== undefined && Number(value.toFixed(precision)) !== value) {
		return `${label} takes at most ${plural(precision, 'digit')} after the point`;
	}
	return undefined;
}

function optionsError(
	field: Extract<Field, { type: 'select' | 'radio' | 'checkboxes' }>,
	value: unknown,
): string | undefined {
	const chosen = Array.isArray(value) ? value : [value];
	if (chosen.some((item) => !field.options.some((option) => option.value === item))) {
		return `${field.label} has an option that no longer exists`;
	}
	return Array.isArray(value) && field.type !== 'radio'
		? countError(field, chosen.length, chosen.length, 'option', '')
		: undefined;
}

function linkError(
	{ label, targets, required }: Extract<Field, { type: 'link' }>,
	value: unknown,
	{ files, terms, entries }: Mentioned,
): string | undefined {
	const link = linkIn(value);
	const kind = link && kindOfLink(link);
	if (!link || !kind) return `${label} has no address`;
	if (targets && !targets.includes(kind)) return `${label} cannot lead to this kind of thing`;
	const problem = link.url !== undefined && urlProblem(link.url);
	if (problem) return `${label} ${problem}`;
	const isGone =
		(link.asset !== undefined && !files.has(link.asset)) ||
		(link.term !== undefined && !terms.has(link.term)) ||
		(link.entry !== undefined && entries !== undefined && !entries.has(link.entry));
	// The site leaves such a link out.
	return isGone && required ? `${label} leads to something that no longer exists` : undefined;
}

/** Rules of the field. The value already has the right type. */
function ruleError(field: Field, value: unknown, mentioned: Mentioned): string | undefined {
	const { label } = field;
	switch (field.type) {
		case 'text':
			return textError(field, value as string);
		case 'textarea':
			return lengthError(label, value as string, field);
		case 'rich_text': {
			if (!isRichText(value)) return undefined;
			const extra = extraFeatures(value, field.allow ?? richTextFeatures);
			if (extra.length > 0) {
				return `${label} has formatting that is not allowed here: ${extra.join(', ').replaceAll('_', ' ')}`;
			}
			for (const { asset } of imagesIn(value)) {
				const file = mentioned.files.get(asset);
				if (file && !isImage(file.type)) return `${label}: ${file.name} is not an image`;
			}
			return lengthError(label, textOf(value), field);
		}
		case 'number':
			return numberError(field, value as number);
		case 'select':
		case 'radio':
		case 'checkboxes':
			return optionsError(field, value);
		case 'date':
		case 'time':
		case 'datetime': {
			const { min, max } = field;
			const show = (limit: string) => limit.replace('T', ' ');
			// Both are written so that texts sort as times do.
			if (min && (value as string) < min) return `${label} cannot be before ${show(min)}`;
			if (max && (value as string) > max) return `${label} cannot be after ${show(max)}`;
			return undefined;
		}
		case 'assets':
			return assetsError(field, value, mentioned.files);
		case 'taxonomy':
			return termsError(field, value, mentioned.terms);
		case 'entries': {
			const ids = entryIds(value);
			if (ids.some((id) => !field.collections.includes(id.split('/')[0]!))) {
				return `${label} has an entry of another collection`;
			}
			const known = ids.filter((id) => mentioned.entries?.has(id) ?? true);
			return countError(field, ids.length, known.length, 'entry', 'no longer exists');
		}
		case 'users': {
			const { length } = userIds(value);
			return countError(field, length, length, 'person', '')?.replace('persons', 'people');
		}
		case 'forms': {
			const ids = formIds(value);
			// The site would show nothing where visitors expect a form, so it stops an optional one too.
			if (ids.some((id) => mentioned.forms?.has(id) === false)) {
				return `${label} has a form that was deleted. Choose another one`;
			}
			if (field.forms && !ids.every((id) => field.forms!.includes(id))) {
				return `${label} has a form that is not allowed here`;
			}
			return countError(field, ids.length, ids.length, 'form', '');
		}
		case 'link':
			return linkError(field, value, mentioned);
		case 'color': {
			const isKnown = field.palette?.some(
				(color) => color.value.toLowerCase() === (value as string).toLowerCase(),
			);
			return field.custom === false && !isKnown
				? `${label} must be a color of the palette`
				: undefined;
		}
		case 'repeater': {
			const { length } = value as unknown[];
			return countError(field, length, length, 'row', '');
		}
		case 'json':
			try {
				JSON.parse(value as string);
				return undefined;
			} catch {
				return `${label} is not valid JSON`;
			}
		default:
			return undefined;
	}
}

/**
 * A draft may be incomplete, so only value types are checked. Publishing also checks required
 * fields and the rules of each field that the form shows. Values without a field are not errors:
 * they stay in the file after a field is removed. For a translation `data` has what it inherits.
 */
export function checkFields(
	blueprint: Form,
	data: Record<string, unknown>,
	mode: 'draft' | 'publish',
	/** Needed for publishing: what `data` refers to. */
	mentioned: Mentioned = { files: new Map(), terms: new Map() },
): FieldError[] {
	const errors: FieldError[] = [];
	const states = mode === 'publish' ? statesOf(blueprint, data) : undefined;
	for (const field of blueprint.fields) {
		const { handle, label, type } = field;
		if (type === 'unsupported' || type === 'instructions' || type === 'divider') continue;
		const state = states?.get(handle);
		// `hasOwn`, because a handle such as `constructor` exists on every object.
		const value = Object.hasOwn(data, handle) ? data[handle] : undefined;
		let message: string | undefined;
		if (isEmpty(value)) {
			if (state?.required) message = `${label} is required`;
		} else {
			message = typeError(field, value);
			if (!message && state && !state.hidden) {
				const broken = ruleError({ ...field, required: state.required }, value, mentioned);
				message = broken && (field.error ?? broken);
			}
		}
		if (message) errors.push({ handle, message });
		if (field.type === 'visual_editor' && state && !state.hidden && !message && !isEmpty(value)) {
			errors.push(...placeErrors(field, value, 'publish', mentioned));
		}
		if (!isStructure(field) || state?.hidden) continue;
		// The message is about all of it, so there is nothing to say about its parts yet.
		if (message && (isEmpty(value) || typeError(field, value))) continue;
		// The names of nested fields say where they are, such as `rows.0.city`.
		valuesInside(type as typeof field.type, value).forEach((values, index) => {
			const isGroup = type === 'group';
			const place = isGroup ? label : `${label}, row ${index + 1}`;
			for (const inner of checkFields(formInside(field), values, mode, mentioned)) {
				errors.push({
					handle: `${handle}.${isGroup ? '' : `${index}.`}${inner.handle}`,
					message: `${place}: ${inner.message}`,
				});
			}
		});
	}
	return errors;
}

/** Mistakes inside a composition. Their handles are `<field>.<id of the element>`. */
function placeErrors(
	{ handle, components }: Extract<Field, { type: 'visual_editor' }>,
	value: unknown,
	mode: 'draft' | 'publish',
	mentioned?: Mentioned,
) {
	const nodes = compositionProblem(value ?? []) ? [] : ((value ?? []) as CompositionNode[]);
	return compositionErrors(
		components,
		nodes,
		mode,
		(fields, props) => checkFields({ fields }, props, mode, mentioned),
		styleErrors,
	).map((error) => ({ ...error, handle: `${handle}.${error.handle}` }));
}

/**
 * What `changes` do that the form does not let anyone do: edit a closed field, or put an element
 * where it does not fit.
 */
export function lockedChanges(
	blueprint: Form,
	before: Record<string, unknown>,
	after: Record<string, unknown>,
	changes: Record<string, unknown>,
): FieldError[] {
	const [was, is] = [statesOf(blueprint, before), statesOf(blueprint, after)];
	const isLocked = (states: typeof was, handle: string) => {
		const state = states.get(handle);
		// A value may change together with the condition that hides it.
		return !!state?.readonly;
	};
	return blueprint.fields
		.filter(
			({ handle }) =>
				Object.hasOwn(changes, handle) && !isDeepStrictEqual(before[handle], after[handle]),
		)
		.flatMap((field) => {
			const { handle, label } = field;
			if (isLocked(was, handle) && isLocked(is, handle)) {
				return [{ handle, message: `${label} cannot be edited here` }];
			}
			if (field.type === 'visual_editor') {
				const errors = [before, after].map((data) => placeErrors(field, data[handle], 'draft'));
				return newErrors(errors[0]!, errors[1]!);
			}
			return isStructure(field) ? lockedInside(field, before[handle], after[handle]) : [];
		});
}

function lockedInside(
	field: Extract<Field, { type: 'group' | 'repeater' }>,
	before: unknown,
	after: unknown,
): FieldError[] {
	const form = formInside(field);
	const old = valuesInside(field.type, before);
	return valuesInside(field.type, after).flatMap((row, index) => {
		// A new row or a new group has what the blueprint gives it. Who and when is not compared.
		const fresh: Record<string, unknown> = {
			...defaultsOf(form, { user: undefined, locale: '' }),
			...Object.fromEntries(
				form.fields.flatMap(({ handle, default_from }) =>
					default_from ? [[handle, row[handle]]] : [],
				),
			),
		};
		// Rows move, so it is enough that one of the earlier rows allows this one.
		const found = [...old, fresh].map((one) => lockedChanges(form, one, row, { ...one, ...row }));
		if (found.some(({ length }) => length === 0)) return [];
		const errors = found[Math.min(index, old.length)] ?? [];
		const place = field.type === 'group' ? '' : `${index}.`;
		return errors.map(({ handle, message }) => ({
			handle: `${field.handle}.${place}${handle}`,
			message: `${field.label}: ${message}`,
		}));
	});
}

/** Values that a new entry starts with. */
export function defaultsOf(
	{ fields }: Pick<Blueprint, 'fields'>,
	context: { user: string | undefined; locale: string; now?: Date },
): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	for (const field of fields) {
		const value = field.type === 'group' ? defaultsOf(field, context) : startValue(field, context);
		// A default that does not fit is reported in the builder. Here it must not stop anyone.
		if (!isEmpty(value) && !typeError(field, value)) values[field.handle] = value;
	}
	return values;
}

/** Why the default of the field does not work. */
export function defaultProblem(field: Field): string | undefined {
	const { type, default_from: from } = field;
	const takes = {
		current_date: ['date', 'time', 'datetime'],
		current_user: ['users'],
		current_locale: ['text'],
	};
	if (from) {
		if (field.default !== undefined) return 'Choose one kind of default';
		return takes[from].includes(type) ? undefined : 'This default does not fit the type';
	}
	if (isEmpty(field.default)) return undefined;
	if (isStructure(field)) return 'Set defaults of the fields inside instead';
	if (field.type === 'visual_editor') return 'A new entry starts with an empty page';
	return typeError(field, field.default);
}

const assetsSchema: z.ZodType<AssetUse[]> = z.array(
	z.strictObject({
		asset: z.string().regex(assetIdPattern),
		alt: z.string().optional(),
		crop: placeCropSchema.optional(),
	}),
);

const termsSchema: z.ZodType<TermUse[]> = z.array(
	z.strictObject({ term: z.string().regex(termIdPattern) }),
);

const entriesSchema: z.ZodType<EntryUse[]> = z.array(
	z.strictObject({ entry: z.string().regex(entryIdPattern) }),
);

const usersSchema: z.ZodType<UserUse[]> = z.array(
	z.strictObject({ user: z.string().regex(/^[\w-]{1,64}$/) }),
);

const formUsesSchema: z.ZodType<FormUse[]> = z.array(
	z.strictObject({ form: z.string().regex(formIdPattern) }),
);

const collectionUseSchema: z.ZodType<CollectionUse[]> = z
	.array(z.strictObject({ entries_of: z.string().regex(collectionPattern) }))
	.length(1);

const linkSchema: z.ZodType<LinkUse[]> = z
	.array(
		z
			.strictObject({
				entry: z.string().regex(entryIdPattern).optional(),
				term: z.string().regex(termIdPattern).optional(),
				asset: z.string().regex(assetIdPattern).optional(),
				url: z.string().max(2000).optional(),
				label: z.string().max(500).optional(),
				new_tab: z.boolean().optional(),
				nofollow: z.boolean().optional(),
				sponsored: z.boolean().optional(),
			})
			.refine(
				({ entry, term, asset, url }) =>
					[entry, term, asset, url].filter((target) => target !== undefined).length === 1,
			),
	)
	.max(1);
