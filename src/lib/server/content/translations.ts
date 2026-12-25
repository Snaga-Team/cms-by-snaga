import { isIndexField } from '../../indexing.ts';
import { isDeepStrictEqual } from 'node:util';
import { elementsIn, isComposition, isLocalPage, readPath } from '../../composition.ts';
import {
	changesLocalLayout,
	copiedProps,
	noteOf,
	notesFor,
	originOnlyName,
	showPage,
	translatedProps,
} from '../../translated-page.ts';
import { isEmpty } from '../blueprints/field-checks.ts';
import { type Blueprint, type Field } from '../blueprints/blueprint-schema.ts';
import type { EntryData } from './entry-files.ts';

/**
 * Kept by the CMS in the file of a translation: for each translated field, the value of the origin
 * it was made from. `null`: the origin was empty. It is not a field: a request cannot change it.
 */
export const BASES = 'translated_from';

type Values = Record<string, unknown>;

/** What people and the site see: without the notes of the CMS about the translation. */
export function withoutBases<T extends Values>({ [BASES]: _, ...data }: T): Omit<T, typeof BASES> {
	return data;
}

/** Reads what it can: the file may be edited by hand. */
export function basesOf(data: Values): Values {
	const bases = data[BASES];
	return typeof bases === 'object' && bases !== null && !Array.isArray(bases)
		? (bases as Values)
		: {};
}

const valueOf = (data: Values | undefined, handle: string) =>
	data && Object.hasOwn(data, handle) ? data[handle] : undefined;

const same = (a: unknown, b: unknown) =>
	isEmpty(a) || isEmpty(b) ? isEmpty(a) && isEmpty(b) : isDeepStrictEqual(a, b);

/**
 * Fields that only the origin locale has, and such properties of elements, see `originOnlyName`. A
 * value left in a translation does not count.
 */
export const originOnly = ({ fields }: Pick<Blueprint, 'fields'>): ReadonlySet<string> =>
	new Set(
		fields.flatMap((field) => {
			if (!field.localizable) return [field.handle];
			if (field.type !== 'visual_editor') return [];
			return Object.entries(field.components).flatMap(([component, { fields: props }]) =>
				props
					.filter(({ localizable }) => !localizable)
					.map(({ handle }) => originOnlyName(field.handle, component, handle)),
			);
		}),
	);

const isPage = (value: unknown) => isLocalPage(value) || isComposition(value);

/**
 * Fields that the translation takes from the origin. `<field>.<element>.<value>` is one value of a
 * page that has the layout of the origin.
 */
export const inheritedFields = (
	data: EntryData,
	origin: EntryData | undefined,
	locked: ReadonlySet<string>,
): string[] =>
	Object.entries(origin ? withoutBases(origin) : {}).flatMap(([handle, source]) => {
		const value = valueOf(data, handle);
		if (locked.has(handle) || isEmpty(value)) return [handle];
		if (!isLocalPage(value) || !isComposition(source)) return [];
		return elementsIn(source).flatMap(({ node: { id, component, props = {} } }) =>
			Object.keys(props)
				.filter(
					(prop) =>
						locked.has(originOnlyName(handle, component, prop)) ||
						isEmpty(readPath({ [handle]: value }, `${handle}.${id}.${prop}`)),
				)
				.map((prop) => `${handle}.${id}.${prop}`),
		);
	});

/** What the translation says itself, with its pages of elements as the site shows them. */
export function ownShown(
	data: EntryData,
	origin: EntryData | undefined,
	locked: ReadonlySet<string>,
): EntryData {
	return Object.fromEntries(
		Object.entries(withoutBases(data)).flatMap(([handle, value]) => {
			if (locked.has(handle)) return [];
			if (isEmpty(value) || !isPage(value)) return [[handle, value]];
			const shown = showPage(value, valueOf(origin, handle), (component, prop) =>
				locked.has(originOnlyName(handle, component, prop)),
			);
			return shown === undefined ? [] : [[handle, shown]];
		}),
	);
}

/** The translation as the site shows it. `origin` must be the live version there, not a draft. */
export function inherit(
	data: EntryData,
	origin: EntryData | undefined,
	locked: ReadonlySet<string>,
): EntryData {
	const inherited = Object.entries(origin ? withoutBases(origin) : {}).filter(
		([handle]) => locked.has(handle) || isEmpty(valueOf(data, handle)),
	);
	return { ...ownShown(data, origin, locked), ...Object.fromEntries(inherited) };
}

/**
 * Translated fields whose origin was published with another value since, with the value they were
 * made from. Texts of a page have paths: moving an element makes none of them older. A draft of the
 * origin does not count. Neither does a field without a note: the file was made by hand, and the next
 * save starts to follow it.
 */
export function outdatedFields(
	data: EntryData | undefined,
	liveOrigin: EntryData | undefined,
	locked: ReadonlySet<string>,
): Values {
	if (!data || !liveOrigin) return {};
	return Object.fromEntries(
		Object.entries(basesOf(data)).flatMap(([handle, base]): [string, unknown][] => {
			const [value, source] = [valueOf(data, handle), valueOf(liveOrigin, handle)];
			// A switch says nothing that can be translated.
			if (locked.has(handle) || isEmpty(value) || isIndexField(handle)) return [];
			if (!isPage(value)) return same(base, source) ? [] : [[handle, base]];
			const components = new Map(
				(isComposition(source) ? elementsIn(source) : []).map(({ node }) => [
					node.id,
					node.component,
				]),
			);
			return translatedProps(value, source).flatMap(({ id, prop, source }) => {
				const note = noteOf(base, id, prop);
				const isLocked = locked.has(originOnlyName(handle, components.get(id)!, prop));
				return !note || isLocked || same(note.value, source)
					? []
					: [[`${handle}.${id}.${prop}`, note.value]];
			});
		}),
	);
}

/** Paths of texts that came into a separate layout from the origin and that nobody has translated. */
export const copiedFields = (data: EntryData | undefined, origin: EntryData | undefined) =>
	Object.entries(data ? withoutBases(data) : {}).flatMap(([handle, value]) =>
		copiedProps(value, valueOf(origin, handle), basesOf(data!)[handle]).map(
			({ id, prop }) => `${handle}.${id}.${prop}`,
		),
	);

/** Whether the edit needs the right `design` even if the site shows the same page. */
export const changesLocalPages = (fields: readonly Field[], before: Values, after: Values) =>
	fields.some(
		({ type, handle }) =>
			type === 'visual_editor' && changesLocalLayout(before[handle], after[handle]),
	);

/**
 * Notes what each translated field was made from. `seen` has the values of the origin that the
 * person looked at, for the fields they translated or found still right. The origin may have changed
 * since, and then the field is outdated at once. For other changed fields it is `origin` as it is. A
 * text of a page has a path for its name in `seen`. `before`: the entry before the edit, as the site
 * shows it.
 */
export function withBases(
	data: EntryData,
	changed: Values,
	seen: Values,
	origin: EntryData | undefined,
	before: EntryData = {},
): EntryData {
	const known = basesOf(data);
	const bases: Values = {};
	for (const [handle, value] of Object.entries(withoutBases(data)).sort(([a], [b]) =>
		a < b ? -1 : 1,
	)) {
		if (handle === 'author' || isEmpty(value)) continue;
		if (isPage(value)) {
			const looked = (id: string, prop: string) => {
				const path = `${handle}.${id}.${prop}`;
				if (Object.hasOwn(seen, path)) return { value: seen[path] };
				const isEdited = !same(
					readPath({ [handle]: value }, path),
					readPath({ [handle]: before[handle] }, path),
				);
				return isEdited ? noteOf(seen[handle], id, prop) : undefined;
			};
			const notes =
				origin && notesFor(value, origin[handle], before[handle], known[handle], looked);
			if (notes ?? known[handle]) bases[handle] = notes ?? known[handle];
			continue;
		}
		if (Object.hasOwn(seen, handle)) bases[handle] = seen[handle] ?? null;
		else if (Object.hasOwn(known, handle) && !Object.hasOwn(changed, handle)) {
			bases[handle] = known[handle];
		} else if (origin) bases[handle] = valueOf(origin, handle) ?? null;
	}
	const next = withoutBases(data);
	return Object.keys(bases).length > 0 ? { ...next, [BASES]: bases } : next;
}
