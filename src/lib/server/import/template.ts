import { seoHandles } from '../../field-types.ts';
import { canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Blueprint, Field } from '../blueprints/blueprint-schema.ts';
import { defaultsOf, isEmpty } from '../blueprints/field-checks.ts';
import { originOnly } from '../content/translations.ts';
import type { Project } from '../content/entry-types.ts';
import type { Collection } from '../storage/collections.ts';
import { OLD_URL } from './cells.ts';
import type { ImportColumn, LeftOutField } from './import-types.ts';
import { readNames, type Names } from './lookups.ts';

/** Where one file goes. */
export interface Target {
	project: Project;
	collection: Collection;
	locale: string;
	blueprint: Blueprint;
	/** Those that have a column. */
	fields: Field[];
	/** The file can have the column with old addresses. */
	hasOldUrl: boolean;
	leftOut: LeftOutField[];
	/** By handle of the field. */
	names: ReadonlyMap<string, Names>;
}

/** The first row under the names of the columns shows how to write. It is not imported. */
export const EXAMPLE_TITLE = 'Example: replace or delete this row';

const simple = new Set<string>(
	[
		'text textarea rich_text number toggle select radio checkboxes date time datetime'.split(' '),
		['color', 'assets', 'taxonomy', 'entries'],
	].flat(),
);
/** Nothing to fill in. */
const decoration = new Set<string>(['instructions', 'divider']);
const isKept = (handle: string) => (seoHandles as readonly string[]).includes(handle);

/** Why the field has no column. */
function reasonOf(
	field: Field,
	access: Access,
	locked: ReadonlySet<string>,
	isOrigin: boolean,
): string | undefined {
	const { handle, type, visibility } = field;
	if (!simple.has(type)) return 'One cell cannot hold it';
	if (!isOrigin && locked.has(handle)) return 'It is the same in all languages';
	if (visibility === 'readonly') return 'It cannot be edited';
	if (visibility === 'hidden') return 'It is hidden in the form';
	if (type === 'taxonomy' && !canSection(access, 'taxonomies', 'view')) {
		return 'Your role does not open Taxonomies';
	}
	if (type === 'assets' && !canSection(access, 'assets', 'view')) {
		return 'Your role does not open Assets';
	}
	return undefined;
}

export async function openTarget(
	project: Project,
	access: Access,
	collection: Collection,
	locale: string,
	/** Of a collection that is not created yet. */
	planned?: Blueprint,
): Promise<Target> {
	const blueprint = planned ?? (await readBlueprint(project.root, collection));
	const locked = originOnly(blueprint);
	const isOrigin = project.config.sites[0]!.locale === locale;
	const fields: Field[] = [];
	const leftOut: LeftOutField[] = [];
	for (const field of blueprint.fields) {
		// Search engines read the texts. The rest of the system fields have good values without a file.
		const isOwn = !field.system || ['title', 'slug'].includes(field.handle) || isKept(field.handle);
		if (!isOwn || decoration.has(field.type)) continue;
		const reason = reasonOf(field, access, locked, isOrigin);
		if (reason) leftOut.push({ label: field.label, required: field.required, reason });
		else fields.push(field);
	}
	const hasOldUrl =
		collection.route !== undefined && !blueprint.fields.some(({ handle }) => handle === OLD_URL);
	const names = await readNames(project, access, fields, locale);
	return { project, collection, locale, blueprint, fields, hasOldUrl, leftOut, names };
}

const clamp = (
	value: string,
	{ min, max }: { min?: string | undefined; max?: string | undefined },
) => (min && value < min ? min : max && value > max ? max : value);

function exampleOf(field: Field, names: Names | undefined): string {
	const several = (values: string[]) => {
		const { min = 1 } = field as { min?: number };
		return values.slice(0, min).join('|');
	};
	switch (field.type) {
		case 'text':
			if (field.pattern) return field.placeholder ?? '';
			if (field.format === 'email') return 'name@example.com';
			if (field.format === 'url') return 'https://example.com';
			if (field.format === 'phone') return '+1 555 010 0000';
			return 'One line of text';
		case 'textarea':
			return 'A few sentences. Lines can break.';
		case 'rich_text':
			return 'Text in **Markdown** with a [link](https://example.com).';
		case 'number': {
			const { min = -Infinity, max = Infinity, integer, precision } = field;
			const plain = integer || precision === 0 ? 12 : 12.5;
			return String(plain < min ? min : plain > max ? max : plain);
		}
		case 'toggle':
			return 'true';
		case 'date':
			return clamp('2026-12-29', field);
		case 'time':
			return clamp('14:30', field);
		case 'datetime':
			return clamp('2026-12-29T14:30', field).replace('T', ' ');
		case 'color':
			return field.palette?.[0]?.value ?? '#336699';
		case 'radio':
			return field.options[0]!.value;
		case 'select':
			return field.multiple
				? several(field.options.map(({ value }) => value))
				: field.options[0]!.value;
		case 'checkboxes':
			return several(field.options.map(({ value }) => value));
		case 'taxonomy':
		case 'entries':
			return several(names?.all.map(({ name }) => name) ?? []);
		case 'assets':
			return 'https://example.com/photo.jpg';
		default:
			return '';
	}
}

function formatOf(field: Field): string {
	const many = (most: number | undefined, one: string, more: string) =>
		most === 1 ? one : `${more}, several with | between them`;
	switch (field.type) {
		case 'text':
			if (field.handle === 'slug') return 'The end of the address. Empty: made from the title';
			if (field.format === 'email') return 'Email address';
			if (field.format === 'url') return 'Web address with https://';
			if (field.format === 'phone') return 'Phone number';
			return field.pattern ? `One line that fits ${field.pattern}` : 'One line of text';
		case 'textarea':
			return 'Text';
		case 'rich_text':
			return 'Markdown, also with images by https:// address. HTML is cleaned';
		case 'number':
			return field.integer ? 'Whole number: 12' : 'Number with a point: 12.5';
		case 'toggle':
			return 'true or false';
		case 'date':
			return 'Date: 2026-12-29';
		case 'time':
			return 'Time: 14:30';
		case 'datetime':
			return 'Date and time: 2026-12-29 14:30';
		case 'color':
			return 'Color: #336699';
		case 'radio':
			return 'One of the values';
		case 'select':
			return field.multiple ? many(field.max, 'One of the values', 'Values') : 'One of the values';
		case 'checkboxes':
			return many(field.max, 'One of the values', 'Values');
		case 'taxonomy':
			return many(field.max, 'Slug of a term', 'Slugs of terms');
		case 'entries':
			return many(field.max, 'Slug of an entry', 'Slugs of entries');
		case 'assets':
			return many(
				field.max,
				'https:// address, or the name of a file in Assets',
				'https:// addresses, or names of files in Assets',
			);
		default:
			return '';
	}
}

/** So many accepted values fit on the screen. */
const MOST_VALUES = 12;

/** A cell of it can be empty: a slug comes from the title, and a default fills the field. */
export function requiredColumns({ fields, blueprint, locale }: Target): string[] {
	const defaults = defaultsOf(blueprint, { user: undefined, locale });
	return fields
		.filter(({ handle, required }) => required && handle !== 'slug' && isEmpty(defaults[handle]))
		.map(({ handle }) => handle);
}

export function columnsOf(target: Target): ImportColumn[] {
	const required = new Set(requiredColumns(target));
	const columns = target.fields.map((field): ImportColumn => {
		const names = target.names.get(field.handle);
		const values =
			'options' in field
				? field.options.map(({ value }) => value)
				: field.type === 'taxonomy'
					? names!.all.map(({ name }) => name)
					: [];
		return {
			name: field.handle,
			label: field.label,
			required: required.has(field.handle),
			format: formatOf(field),
			values: values.slice(0, MOST_VALUES),
			more: Math.max(values.length - MOST_VALUES, 0),
			example:
				field.handle === 'title'
					? EXAMPLE_TITLE
					: field.handle === 'slug'
						? 'example'
						: exampleOf(field, names),
		};
	});
	if (target.hasOldUrl) {
		columns.push({
			name: OLD_URL,
			label: 'Old address',
			required: false,
			format: 'Where the page was, for a redirect',
			values: [],
			more: 0,
			example: '/old/example',
		});
	}
	return columns;
}
