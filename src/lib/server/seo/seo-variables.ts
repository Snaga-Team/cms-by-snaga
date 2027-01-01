import { isImage } from '../../asset-types.ts';
import type { PropertyKind } from '../../schema-config.ts';
import { isRichText, textOf } from '../../rich-text.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint, readTaxonomyFields } from '../blueprints/blueprint-read.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import { listCollections } from '../storage/collections.ts';
import type { Project } from '../content/entry-types.ts';
import { GLOBAL_SETS, listSets } from '../globals/globals.ts';
import { isSameOwner } from './seo-owners.ts';
import type { SeoOwner, SeoVariable } from './seo-types.ts';
import { listTaxonomies } from '../taxonomies/taxonomies.ts';

const VARIABLE = /\{([a-z0-9_-]+(?:\.[a-z0-9_-]+)*)\}/gi;
export const variablesIn = (template: string): string[] =>
	[...template.matchAll(VARIABLE)].map(([, name]) => name!);

export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();
/** What stood between two values and has only one now: `Prices — `. */
export const LOOSE_ENDS = /^[\s—–|·•:,/-]+|[\s—–|·•:,/-]+$/g;

export async function fill(template: string, valueOf: (name: string) => Promise<string>) {
	const values = new Map<string, string>();
	for (const name of variablesIn(template)) {
		if (!values.has(name)) values.set(name, oneLine(await valueOf(name)));
	}
	// Values are put in as they are: what looks like a variable in them stays a text.
	const text = template.replace(VARIABLE, (_, name: string) => values.get(name)!);
	return oneLine([...values.values()].includes('') ? text.replace(LOOSE_ENDS, '') : text);
}

/** Variables that the field gives. Lists have no single value, so they give none. */
export function variablesOf(field: Field): { name: string; label: string }[] {
	const { handle, label, system } = field;
	if (system && handle !== 'title' && handle !== 'slug') return [];
	switch (field.type) {
		case 'text':
		case 'textarea':
		case 'rich_text':
		case 'radio':
		case 'number':
		case 'date':
		case 'time':
		case 'datetime':
			return [{ name: handle, label }];
		case 'select':
			return field.multiple ? [] : [{ name: handle, label }];
		case 'taxonomy':
		case 'entries':
			return field.max === 1 ? [{ name: `${handle}.title`, label: `${label} → Title` }] : [];
		case 'users':
			return field.max === 1 ? [{ name: `${handle}.name`, label: `${label} → Name` }] : [];
		default:
			return [];
	}
}
/** What the field can give to structured data. Names are those of variables. */
export function sourcesOf(field: Field): { name: string; label: string; kinds: PropertyKind[] }[] {
	const { handle: name, label, type, system } = field;
	if (name === 'slug') return [];
	if (type === 'link' && !system) return [{ name, label, kinds: ['url'] }];
	if (type === 'assets' && !system) {
		const { types } = field;
		return !types || types.some(isImage) ? [{ name, label, kinds: ['image'] }] : [];
	}
	const kinds = kindsByType[type];
	return kinds ? variablesOf(field).map((one) => ({ ...one, kinds })) : [];
}
const kindsByType: Partial<Record<Field['type'], PropertyKind[]>> = {
	text: ['text', 'person', 'url'],
	textarea: ['text'],
	rich_text: ['text'],
	radio: ['text'],
	select: ['text'],
	number: ['number', 'text'],
	date: ['date'],
	datetime: ['date'],
	taxonomy: ['text', 'person'],
	entries: ['text', 'person'],
	users: ['text', 'person'],
};
/** Sources that are no fields. */
export const pageSources = {
	description: '@description',
	image: '@image',
	modified: '@modified',
	url: '@url',
	/** The home page of the site. */
	site: '@site',
} as const;

export function plainText(field: Field, value: unknown): string {
	if (isRichText(value)) return textOf(value);
	if (typeof value === 'number') return String(value);
	if (typeof value !== 'string') return '';
	const options = field.type === 'select' || field.type === 'radio' ? field.options : [];
	return options.find((option) => option.value === value)?.label ?? value;
}

/**
 * Those that the person may use: what is closed to them is as good as missing. With `owner` only
 * its own fields are there, not those of all pages.
 */
export async function listVariables(
	project: Project,
	access: Access,
	owner?: SeoOwner,
): Promise<SeoVariable[]> {
	const { root, config } = project;
	const found = new Map<string, SeoVariable>();
	const add = (group: SeoVariable['group'], name: string, label: string) => {
		if (!found.has(name)) found.set(name, { name, label, group });
	};
	add('System', 'site_name', 'Site name');
	add('System', 'locale', 'Locale');
	add('Entry fields', 'title', 'Title');
	for (const collection of await listCollections(root)) {
		const { handle, route } = collection;
		if (!route || (owner && !isSameOwner(owner, { kind: 'collections', handle }))) continue;
		if (!config.sites.some(({ locale }) => can(access, 'view', handle, locale))) continue;
		for (const field of (await readBlueprint(root, collection)).fields) {
			for (const { name, label } of variablesOf(field)) add('Entry fields', name, label);
		}
	}
	if (canSection(access, 'taxonomies', 'view')) {
		for (const { handle, route } of await listTaxonomies(root)) {
			if (!route || (owner && !isSameOwner(owner, { kind: 'taxonomies', handle }))) continue;
			for (const field of await readTaxonomyFields(root, handle)) {
				if (field.type !== 'text' && field.type !== 'textarea') continue;
				add('Entry fields', field.handle, field.label);
			}
		}
	}
	if (canSection(access, 'globals', 'view')) {
		for (const { handle, title } of await listSets(root, GLOBAL_SETS)) {
			for (const field of (await GLOBAL_SETS.readBlueprint(root, handle, [])).fields) {
				if (['taxonomy', 'entries', 'users'].includes(field.type)) continue;
				for (const { name, label } of variablesOf(field)) {
					add('Globals', `globals.${handle}.${name}`, `${title} → ${label}`);
				}
			}
		}
	}
	return [...found.values()];
}
