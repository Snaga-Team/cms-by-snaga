import { isDeepStrictEqual } from 'node:util';
import { PAGES, adminPath } from '../../admin-path.ts';
import { assetUses } from '../../asset-types.ts';
import type { RawField } from '../../blueprint-draft.ts';
import { isComposition, isLocalPage } from '../../composition.ts';
import { statesOf } from '../../conditions.ts';
import { infoOf, type FieldType, type FieldError } from '../../field-types.ts';
import { partsOf, placed } from '../../menu.ts';
import { entryIds } from '../../relations.ts';
import { isRichText, type RichText, type RichTextNode } from '../../rich-text.ts';
import { formInside, isStructure, isValues, valuesInside } from '../../structure.ts';
import { termIds } from '../../taxonomy.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { findAssets } from '../assets/assets.ts';
import type { Asset } from '../assets/asset-schemas.ts';
import type { Owner } from './blueprint-files-types.ts';
import { assetIdsIn } from './references-in.ts';
import { isEmpty, typeError } from './field-checks.ts';
import { keptHandles, type Field, type Form } from './blueprint-schema.ts';
import {
	entryPath,
	listDeletedKeys,
	listRefs,
	loadEntries,
	originOf,
	serialize,
} from '../content/entry-files.ts';
import type { EntryData, Project } from '../content/entry-types.ts';
import { hashOf, type FileEdit } from '../storage/files.ts';
import { GLOBAL_SETS, listVersions, valuesPath } from '../globals/globals.ts';
import { itemsOf, MENUS_KIND } from '../navigation/menus.ts';
import type { ReviewChange } from '../content/reviews.ts';
import type { TermData } from '../taxonomies/taxonomies.ts';
import { listTermFiles } from '../taxonomies/taxonomy-changes.ts';
import { BASES, inherit, originOnly } from '../content/translations.ts';
import type {
	AffectedThing,
	Change,
	ChangeKind,
	SchemaChange,
	Thing,
	UnusedValues,
} from './schema-changes-types.ts';

type Values = Record<string, unknown>;

/** A field got another handle. */
export interface Move {
	/** Where the file has it, such as `billing/city`. */
	from: string;
	/** The new handle alone: the groups around it can have moves of their own. */
	to: string;
	/** False: the values stay under the old handle, and the new one starts empty. */
	migrate: boolean;
}

export type Changes = Map<string, Change>;

/** One file with values of the blueprint. */
interface Saved {
	thing: Thing;
	locale: string;
	state: 'live' | 'draft';
	path: string;
	version: string;
	data: Values;
	write: (data: Values) => string;
}

/** Everything saved with the blueprint: live versions, drafts and deleted ones. */
async function readSaved(project: Project, owner: Owner): Promise<Saved[]> {
	const { root } = project;
	const { area, handle } = owner;
	const things = new Map<string, Thing>();
	const thingOf = (key: string, isDeleted: boolean, locale: string, title: unknown) => {
		const id = `${area}/${handle}/${isDeleted ? 'deleted/' : ''}${key}`;
		const thing = things.get(id) ?? { id, titles: new Map(), isDeleted, owner, key };
		things.set(id, thing);
		thing.titles.set(locale, typeof title === 'string' && title ? title : key);
		return thing;
	};
	if (area === 'fieldsets') return [];
	if (area === 'collections') {
		const refs = await listRefs(root, handle, undefined, { all: true });
		for (const key of await listDeletedKeys(root, handle)) {
			refs.push(...(await listRefs(root, handle, key, { all: true })));
		}
		return (await loadEntries(root, refs)).flatMap((entry) =>
			(['live', 'draft'] as const).flatMap((state) => {
				const file = entry[state];
				if (!file) return [];
				const { key, locale, deleted = false } = entry;
				return {
					thing: thingOf(key, deleted, locale, file.data.title),
					locale,
					state,
					path: entryPath(root, entry, state),
					version: file.version,
					data: file.data,
					write: (data) => serialize(data as EntryData),
				} satisfies Saved;
			}),
		);
	}
	const origin = originOf(project);
	if (area === 'taxonomies') {
		return (await listTermFiles(root, handle)).map(
			({ key, data, version, path, isDeleted, write }) => ({
				thing: thingOf(key, isDeleted, origin, data.title?.[origin]),
				locale: origin,
				state: 'live',
				path,
				version,
				data,
				write: (next) => write(next as TermData),
			}),
		);
	}
	const kind = area === 'globals' ? GLOBAL_SETS : MENUS_KIND;
	return [...(await listVersions(root, kind, handle, undefined, { all: true }))].flatMap(
		([locale, versions]) =>
			(['live', 'draft'] as const).flatMap((state) => {
				const file = versions[state];
				if (!file) return [];
				return {
					thing: thingOf(locale, false, locale, `${owner.title} · ${locale.toUpperCase()}`),
					locale,
					state,
					path: valuesPath(root, kind, handle, locale, state),
					version: file.version,
					data: file.data,
					write: (data) => serialize(data as EntryData),
				} satisfies Saved;
			}),
	);
}

/**
 * Gives `change` the values as the form has them. A term keeps texts by locale inside each field, a
 * menu keeps fields of all items side by side as `<id>.<field>`.
 */
function mapRows(area: Owner['area'], data: Values, change: (row: Values, name: string) => Values) {
	if (area === 'taxonomies') {
		const texts = Object.entries(data).filter(([, value]) => isValues(value)) as [string, Values][];
		const next: Values = Object.fromEntries(
			Object.entries(data).filter(([, value]) => !isValues(value)),
		);
		let isChanged = false;
		for (const locale of new Set(texts.flatMap(([, value]) => Object.keys(value)))) {
			const row = Object.fromEntries(
				texts.flatMap(([field, value]) =>
					Object.hasOwn(value, locale) ? [[field, value[locale]]] : [],
				),
			);
			const changed = change(row, locale);
			isChanged ||= !isDeepStrictEqual(changed, row);
			for (const [field, text] of Object.entries(changed)) {
				((next[field] ??= {}) as Values)[locale] = text;
			}
		}
		return isChanged ? next : data;
	}
	if (area === 'navigation') {
		const items = new Map<string, Values>();
		for (const [name, value] of Object.entries(data)) {
			const parts = partsOf(name);
			if (parts) items.set(parts[0], { ...items.get(parts[0]), [parts[1]]: value });
		}
		const next = Object.entries(data).filter(([name]) => !partsOf(name));
		for (const [id, row] of items) {
			for (const [name, value] of Object.entries(change(row, id))) {
				next.push([`${id}.${name}`, value]);
			}
		}
		return Object.fromEntries(next);
	}
	return change(data, '');
}

/** The texts of a document without any formatting. */
function plainText({ content }: RichText): string | undefined {
	const lines: string[] = [];
	const isBare = ({ attrs = {} }: RichTextNode) =>
		Object.values(attrs).every((value) => value === null || value === undefined);
	for (const block of content) {
		const inside = block.content ?? [];
		const isPlain = inside.every(({ type, marks = [] }) => type === 'text' && marks.length === 0);
		if (block.type !== 'paragraph' || !isBare(block) || !isPlain) return undefined;
		lines.push(inside.map(({ text = '' }) => text).join(''));
	}
	return lines.join('\n');
}
const documentOf = (text: string): RichText => ({
	type: 'doc',
	content: text.split('\n').map((line) => ({
		type: 'paragraph',
		...(line && { content: [{ type: 'text', text: line }] }),
	})),
});
const isJson = (text: string) => {
	try {
		JSON.parse(text);
		return true;
	} catch {
		return false;
	}
};

type Files = ReadonlyMap<string, Asset>;
/** The value as `field` keeps it. Undefined when something in it would be lost. */
function convert(field: Field, value: unknown, files: Files): unknown {
	const { type } = field;
	if (type === 'unsupported' || !infoOf(type)?.hasValue) return undefined;
	// Texts of a translation, for the elements of the origin.
	if (isLocalPage(value)) return type === 'visual_editor' ? value : undefined;
	// Rows of a repeater would lose everything that the elements have.
	if (type !== 'visual_editor' && isComposition(value)) return undefined;
	let next = value;
	const takesMany = type === 'checkboxes' || (field.type === 'select' && field.multiple);
	if (takesMany) {
		if (typeof value === 'string') next = [value];
	} else if (['text', 'textarea', 'code', 'json', 'select', 'radio'].includes(type)) {
		if (typeof value === 'number' || typeof value === 'boolean') next = String(value);
		else if (Array.isArray(value) && value.length === 1) next = value[0];
		else if (isRichText(value)) next = plainText(value);
	} else if (typeof value === 'string') {
		if (type === 'number' && String(Number(value)) === value) next = Number(value);
		else if (type === 'toggle' && /^(true|false)$/.test(value)) next = value === 'true';
		else if (type === 'rich_text') next = documentOf(value);
	}
	if (next === undefined || typeError(field, next)) return undefined;
	switch (field.type) {
		// The control has one line and would drop the others.
		case 'text':
			return /[\n\r]/.test(next as string) ? undefined : next;
		case 'json':
			return isJson(next as string) ? next : undefined;
		case 'select':
		case 'radio':
		case 'checkboxes':
			return (Array.isArray(next) ? next : [next]).every((item) =>
				field.options.some((option) => option.value === item),
			)
				? next
				: undefined;
		case 'assets':
			// The site leaves out a file that is gone, whatever the container is.
			return assetUses(next).every(({ asset }) => {
				const file = files.get(asset);
				return !file || file.container === field.container;
			})
				? next
				: undefined;
		case 'taxonomy':
			return termIds(next).every((id) => id.startsWith(`${field.taxonomy}/`)) ? next : undefined;
		case 'entries':
			return entryIds(next).every((id) => field.collections.includes(id.split('/')[0]!))
				? next
				: undefined;
		case 'group':
			return isRichText(next) ? undefined : next;
		default:
			return next;
	}
}

type MovesFrom = ReadonlyMap<string, Move>;
interface Level {
	before: Form;
	after: Form;
	/** `billing/` in the old blueprint and in the new one. */
	from: string;
	to: string;
}
const EMPTY: Form = { fields: [] };
const insideOf = (field: Field | undefined): Form =>
	field && isStructure(field) ? formInside(field) : EMPTY;
const levelInside = ({ from, to }: Level, old: Field | undefined, field: Field): Level => ({
	before: insideOf(old),
	after: insideOf(field),
	from: `${from}${(old ?? field).handle}/`,
	to: `${to}${field.handle}/`,
});

/** What the field was before the change. */
function oldOf({ before, from }: Level, field: Field, moves: MovesFrom): Field | undefined {
	return (
		before.fields.find(
			({ handle }) => moves.has(from + handle) && moves.get(from + handle)!.to === field.handle,
		) ?? before.fields.find(({ handle }) => handle === field.handle && !moves.has(from + handle))
	);
}
const typeOf = (field: Field) => (field.type === 'unsupported' ? field.originalType : field.type);
const labelOfType = (field: Field) => infoOf(typeOf(field))?.label ?? typeOf(field);
const settingOf = (field: Field, name: string) => {
	const settings: Values = { ...field };
	return settings[name] || undefined;
};
/** Settings that decide which values fit. */
const changedSetting = (old: Field, field: Field) =>
	['multiple', 'container', 'taxonomy'].find(
		(name) => settingOf(old, name) !== settingOf(field, name),
	);

const add = (
	changes: Changes,
	kind: ChangeKind,
	path: string,
	label: string,
	more: Pick<Change, 'from' | 'to'> = {},
): Change => {
	const id = `${kind}:${path}`;
	const known = changes.get(id);
	const change = known ?? { kind, path, label, ...more, things: new Map(), blocked: new Map() };
	changes.set(id, change);
	return change;
};

/** Differences of the blueprints themselves, whatever is saved. */
function compare(level: Level, moves: MovesFrom, changes: Changes): void {
	const { before, after, from, to } = level;
	const kept = new Set<string>();
	for (const field of after.fields) {
		const { handle, label } = field;
		const path = to + handle;
		const old = oldOf(level, field, moves);
		if (!old) {
			if (!field.system) add(changes, 'added', path, label, { to: labelOfType(field) });
			continue;
		}
		kept.add(old.handle);
		const count = changes.size;
		const move = moves.get(from + old.handle);
		if (move) {
			const names = { from: old.handle, to: handle };
			add(changes, move.migrate ? 'renamed' : 'handle', path, label, names);
		}
		if (typeOf(old) !== typeOf(field)) {
			const names = { from: labelOfType(old), to: labelOfType(field) };
			add(changes, 'type', path, label, names);
		} else {
			const setting = changedSetting(old, field);
			if (setting) add(changes, 'setting', path, label, { to: setting });
		}
		if (field.required && !old.required) add(changes, 'required', path, label);
		if (field.localizable !== old.localizable) {
			add(changes, 'localizable', path, label, { to: field.localizable ? 'on' : 'off' });
		}
		const own = (one: Field) => ({ ...one, handle: '', fields: undefined });
		if (changes.size === count && !isDeepStrictEqual(own(old), own(field))) {
			add(changes, 'edited', path, label);
		}
		if (isStructure(field)) compare(levelInside(level, old, field), moves, changes);
	}
	for (const { handle, label, system } of before.fields) {
		if (!kept.has(handle) && !system) add(changes, 'removed', from + handle, label);
	}
}

interface Context {
	moves: MovesFrom;
	files: Files;
	isTranslation: boolean;
	/** One value that the change touches. */
	note: (kind: ChangeKind, path: string, field: Field, isBlocked?: boolean) => void;
}

/** The values as the new blueprint has them. What nothing asked to move stays where it is. */
function migrate(level: Level, data: Values, context: Context): Values {
	const { before, after, from, to } = level;
	const { moves, files, note } = context;
	const next: Values = {};
	for (const [name, value] of Object.entries(data)) {
		const move = moves.get(from + name);
		const target = move?.migrate ? move.to : name;
		const field = after.fields.find(({ handle }) => handle === target);
		const former = before.fields.find(({ handle }) => handle === name);
		const isFilled = !isEmpty(value);
		const isTaken = Object.hasOwn(next, target);
		if (!isFilled) {
			if (!isTaken) next[target] = value;
			continue;
		}
		if (isTaken && !isEmpty(next[target])) {
			// Two values for one place. Nothing is written then.
			note('renamed', to + target, field ?? former!, true);
			continue;
		}
		if (!field) {
			const renamed = after.fields.find(({ handle }) => handle === move?.to);
			if (renamed) note('handle', to + renamed.handle, renamed);
			// A page is moved somewhere by hand first, see blueprints.md, section 13.
			else if (former) note('removed', from + name, former, former.type === 'visual_editor');
			next[target] = value;
			continue;
		}
		const path = to + target;
		const origin = oldOf(level, field, moves);
		const old = origin?.handle === name ? origin : undefined;
		if (move?.migrate) note('renamed', path, field);
		if (context.isTranslation && old && old.localizable !== field.localizable) {
			note('localizable', path, field);
		}
		const isRetyped = old && typeOf(old) !== typeOf(field);
		const kind = !old ? 'restored' : isRetyped ? 'type' : changedSetting(old, field) && 'setting';
		next[target] = value;
		if (kind) {
			const isRebuilt = isRetyped && (isStructure(old) || isStructure(field));
			const converted = isRebuilt ? undefined : convert(field, value, files);
			note(kind, path, field, converted === undefined);
			if (converted === undefined) continue;
			next[target] = converted;
		}
		if (!isStructure(field)) continue;
		const inside = levelInside(level, old, field);
		// One line about the whole group is enough, unless something in it does not fit.
		const quiet: Context = old
			? context
			: {
					...context,
					note: (kind, path, one, isBlocked) => isBlocked && note(kind, path, one, true),
				};
		if (field.type === 'group') {
			if (isValues(value)) next[target] = migrate(inside, value, quiet);
		} else if (Array.isArray(value)) {
			next[target] = value.map((row) => (isValues(row) ? migrate(inside, row, quiet) : row));
		}
	}
	return next;
}

/** Required fields without a value, as publishing sees them. */
function missingIn(form: Form, data: Values, at = ''): Map<string, Field> {
	const states = statesOf(form, data);
	const found = new Map<string, Field>();
	for (const field of form.fields) {
		const state = states.get(field.handle)!;
		if (state.hidden || field.type === 'unsupported' || !infoOf(field.type)?.hasValue) continue;
		const value = data[field.handle];
		const path = at + field.handle;
		if (isEmpty(value) && state.required) {
			found.set(path, field);
			continue;
		}
		if (!isStructure(field)) continue;
		for (const values of valuesInside(field.type, value)) {
			const inside = missingIn(formInside(field), values, `${path}/`);
			for (const [path, one] of inside) found.set(path, one);
		}
	}
	return found;
}
/** Where the field of the old blueprint is in the new one. */
function pathAfter(path: string, moves: MovesFrom): string {
	const parts = path.split('/');
	return parts
		.map((part, index) => moves.get(parts.slice(0, index + 1).join('/'))?.to ?? part)
		.join('/');
}

export interface Plan {
	changes: Changes;
	/** Files with values that change together with the blueprint. */
	edits: FileEdit[];
	/** What waits for a decision of a reviewer in the collection. */
	review: ReviewChange | undefined;
}

/** What the change does to everything saved with the blueprint. Writes nothing. */
export async function planChange(
	project: Project,
	owner: Owner,
	before: Form,
	after: Form,
	allMoves: readonly Move[],
): Promise<Plan> {
	const moves: MovesFrom = new Map(allMoves.map((move) => [move.from, move]));
	const changes: Changes = new Map();
	const level: Level = { before, after, from: '', to: '' };
	compare(level, moves, changes);
	const saved = await readSaved(project, owner);
	const files = await findAssets(project.root, assetIdsIn(saved.map(({ data }) => data)));
	const origin = originOf(project);

	const contextFor = (locale: string, note: Context['note']): Context => ({
		moves,
		files,
		isTranslation: locale !== origin,
		note,
	});
	const rewrite = (data: Values, locale: string, note: Context['note']): Values => {
		const { [BASES]: bases, ...own } = data;
		const change = (values: Values, told: Context['note']) =>
			mapRows(owner.area, values, (row) => migrate(level, row, contextFor(locale, told)));
		// What a translation was made from keeps up with the origin. Nothing is lost when it cannot.
		return {
			...change(own, note),
			...(bases !== undefined && {
				[BASES]: isValues(bases) ? change(bases, () => {}) : bases,
			}),
		};
	};

	const edits: FileEdit[] = [];
	const versions = new Map<string, string>();
	const migrated = new Map<Saved, Values>();
	for (const file of saved) {
		const next = rewrite(file.data, file.locale, (kind, path, field, isBlocked) => {
			const change = add(changes, kind, path, field.label, { to: labelOfType(field) });
			change.things.set(file.thing.id, file.thing);
			if (isBlocked) change.blocked.set(file.thing.id, file.thing);
		});
		migrated.set(file, next);
		if (isDeepStrictEqual(next, file.data)) continue;
		const text = file.write(next);
		edits.push({ path: file.path, version: file.version, text });
		versions.set(file.version, hashOf(text));
	}

	/** The values with what a translation takes from the origin. */
	const shown = (file: Saved, form: Form, dataOf: (file: Saved) => Values): Values[] => {
		const { area } = owner;
		const data = dataOf(file);
		const rows: Values[] = [];
		if (area === 'taxonomies') {
			const { [BASES]: _, ...texts } = data;
			mapRows(area, texts, (row, locale) => (locale === origin && rows.push(row), row));
			return rows;
		}
		const same = saved.filter(({ thing, locale }) =>
			area === 'collections' ? thing === file.thing && locale === origin : locale === origin,
		);
		const from = same.find(({ state }) => state === file.state) ?? same[0];
		const locked = area === 'navigation' ? new Set<string>() : originOnly(form);
		const source = file.locale === origin || !from ? undefined : dataOf(from);
		// A menu keeps texts of removed items: nobody fills them in.
		const ids =
			area === 'navigation' &&
			new Set(placed(itemsOf((from?.data ?? {}) as EntryData)).map(({ key }) => key));
		mapRows(area, inherit(data as EntryData, source as EntryData, locked), (row, id) => {
			if (!ids || ids.has(id)) rows.push(row);
			return row;
		});
		return rows;
	};
	for (const file of saved) {
		if (file.thing.isDeleted) continue;
		const known = new Set(
			shown(file, before, ({ data }) => data).flatMap((row) =>
				[...missingIn(before, row).keys()].map((path) => pathAfter(path, moves)),
			),
		);
		for (const row of shown(file, after, (one) => migrated.get(one)!)) {
			for (const [path, field] of missingIn(after, row)) {
				if (known.has(path)) continue;
				add(changes, 'required', path, field.label).things.set(file.thing.id, file.thing);
			}
		}
	}
	for (const { kind, path } of [...changes.values()]) {
		if (kind === 'restored') changes.delete(`added:${path}`);
	}
	return {
		changes,
		edits,
		review:
			owner.area === 'collections'
				? {
						collection: owner.handle,
						change: ({ version, data, locale }) => ({
							version: versions.get(version) ?? version,
							data: rewrite(data, locale, () => {}) as EntryData,
						}),
					}
				: undefined,
	};
}

/** Adds changes of a blueprint to those of the fieldset in it. */
export function mergeChanges(all: Changes, more: Changes, places: readonly string[]): void {
	for (const change of more.values()) {
		const place = places.find((one) => change.path.startsWith(`${one}/`));
		if (place === undefined) continue;
		const { kind, label, from, to } = change;
		const own = add(all, kind, change.path.slice(place.length + 1), label, { from, to });
		for (const [id, thing] of change.things) own.things.set(id, thing);
		for (const [id, thing] of change.blocked) own.blocked.set(id, thing);
		if (kind === 'restored') all.delete(`added:${own.path}`);
	}
}

const nouns: Record<Owner['area'], [string, string]> = {
	collections: ['entry', 'entries'],
	taxonomies: ['term', 'terms'],
	globals: ['locale', 'locales'],
	navigation: ['locale', 'locales'],
	fieldsets: ['place', 'places'],
};
/** `3 entries have`. */
const having = ({ area, handle }: Pick<Owner, 'area' | 'handle'>, amount: number) => {
	const [one, many] = handle === PAGES && area === 'collections' ? ['page', 'pages'] : nouns[area];
	return amount === 1 ? `1 ${one} has` : `${amount} ${many} have`;
};

/** Changes that would lose values. */
export function blockedErrors(owner: Owner, changes: Changes): FieldError[] {
	return [...changes.values()].flatMap(({ kind, path, label, to, blocked }) => {
		if (blocked.size === 0) return [];
		const some = having(owner, blocked.size);
		switch (kind) {
			case 'renamed':
				return {
					handle: `${path}.handle`,
					message: `${some} values under “${path.split('/').at(-1)}” already. Choose another handle.`,
				};
			case 'type':
				return {
					handle: `${path}.type`,
					message: `${some} values of “${label}” that cannot become ${to}. Add a separate field instead.`,
				};
			case 'removed':
				return {
					handle: `${path}.handle`,
					message: `${some} elements in “${label}”. Move them somewhere else before you remove it.`,
				};
			case 'setting':
				return {
					handle: `${path}.${to}`,
					message: `${some} values of “${label}” that would no longer fit.`,
				};
			default:
				return {
					handle: `${path}.handle`,
					message: `${some} values under this handle that do not fit ${to}. Choose another type or handle.`,
				};
		}
	});
}

const isRisky = ({ kind, things }: Change) =>
	kind !== 'added' && kind !== 'edited' && things.size > 0;
export const needsReview = (changes: Changes) => [...changes.values()].some(isRisky);

/** Names what the person saw: another draft or other counts need another look. */
export const reviewToken = (yaml: string, moves: readonly Move[], changes: Changes) =>
	hashOf(
		JSON.stringify([
			yaml,
			moves,
			[...changes.values()].map(({ kind, path, things, blocked }) => [
				kind,
				path,
				[...things.keys()].sort(),
				[...blocked.keys()].sort(),
			]),
		]),
	);

const MOST = 50;
function describeThing(access: Access, { owner, key, titles, isDeleted }: Thing): AffectedThing[] {
	const { area, handle } = owner;
	if (isDeleted) return [];
	if (area !== 'collections') {
		if (!canSection(access, area as 'globals', 'view')) return [];
		const path =
			area === 'taxonomies'
				? `/admin/taxonomies/${handle}`
				: `/admin/${area}/${handle}?locale=${encodeURIComponent(key)}`;
		return [{ title: [...titles.values()][0]!, path }];
	}
	const seen = [...titles].find(([locale]) => can(access, 'view', handle, locale));
	if (!seen) return [];
	const [locale, title] = seen;
	return [{ title, path: `/admin/${adminPath(handle, key)}?locale=${encodeURIComponent(locale)}` }];
}
export const describeChanges = (access: Access, changes: Changes): SchemaChange[] =>
	[...changes.values()].map((change) => {
		const { kind, path, label, from, to, things, blocked } = change;
		const inNeed = blocked.size > 0 ? blocked : things;
		return {
			kind,
			path,
			label,
			from,
			to,
			uses: things.size,
			blocked: blocked.size,
			isRisky: isRisky(change),
			affected: [...inNeed.values()]
				.flatMap((thing) => describeThing(access, thing))
				.slice(0, MOST),
		};
	});

/** Values as a form has them, with the entry, the term or the locale they are in. */
export interface SavedRow {
	thing: string;
	values: Values;
}
export async function savedRows(project: Project, owner: Owner): Promise<SavedRow[]> {
	return (await readSaved(project, owner)).flatMap(({ thing, data: { [BASES]: _, ...data } }) => {
		const rows: SavedRow[] = [];
		mapRows(owner.area, data, (values) => {
			rows.push({ thing: thing.id, values });
			return values;
		});
		return rows;
	});
}
export const rowsInside = (rows: SavedRow[], { handle, type }: Field): SavedRow[] =>
	type === 'group' || type === 'repeater'
		? rows.flatMap(({ thing, values }) =>
				valuesInside(type, values[handle]).map((inside) => ({ thing, values: inside })),
			)
		: [];

/** The order is a guess at the type: the file of an entry does not name it. */
const guesses = [
	'toggle',
	'number',
	'date',
	'datetime',
	'time',
	'color',
	'assets',
	'taxonomy',
	'entries',
	'users',
	'forms',
	'link',
	'rich_text',
	'group',
	'repeater',
	'text',
	'textarea',
	'select',
	'checkboxes',
	'code',
	'json',
] as const satisfies FieldType[];

function fieldsFor(
	handle: string,
	values: unknown[],
	files: Files,
	area: Owner['area'],
): RawField[] {
	const settingsFor = (type: FieldType): Partial<RawField> | undefined => {
		const only = (names: (string | undefined)[]) =>
			new Set(names).size === 1 ? names[0] : undefined;
		switch (type) {
			case 'assets': {
				const uses = values.flatMap(assetUses);
				const container = only(uses.flatMap(({ asset }) => files.get(asset)?.container ?? []));
				return container === undefined ? undefined : { container };
			}
			case 'taxonomy': {
				const taxonomy = only(values.flatMap(termIds).map((id) => id.split('/')[0]));
				return taxonomy === undefined ? undefined : { taxonomy };
			}
			case 'entries':
				return {
					collections: [...new Set(values.flatMap(entryIds).map((id) => id.split('/')[0]!))],
				};
			case 'select':
			case 'checkboxes': {
				const all = values.flat();
				const isChoice = all.every((one) => typeof one === 'string' && one.length <= 60);
				const names = [...new Set(all as string[])];
				if (!isChoice || names.length > 20) return undefined;
				return { options: names.map((value) => ({ value, label: value })) };
			}
			case 'group':
			case 'repeater': {
				const rows = values.flatMap((value) => valuesInside(type, value));
				const names = new Set(rows.flatMap(Object.keys));
				const fields = [...names].flatMap((name) => {
					const inside = rows.map((row) => row[name]).filter((value) => !isEmpty(value));
					return inside.length > 0 ? fieldsFor(name, inside, files, area).slice(0, 1) : [];
				});
				return fields.length > 0 ? { fields } : undefined;
			}
			default:
				return {};
		}
	};
	const isTerm = area === 'taxonomies';
	return guesses.flatMap((type) => {
		if (isTerm && type !== 'text' && type !== 'textarea') return [];
		const settings = settingsFor(type);
		if (!settings) return [];
		const raw = { handle, type, ...settings } as RawField;
		// Not parsed: `convert` reads only the settings that the guess above gives.
		const field = { label: handle, ...raw } as Field;
		// The label is made from the handle, so it is not written.
		return values.every((value) => isDeepStrictEqual(convert(field, value, files), value))
			? [raw]
			: [];
	});
}

/** Which fields have values, and which values have no field, at any depth. */
export async function findValues(
	project: Project,
	area: Owner['area'],
	fields: Field[],
	rows: SavedRow[],
): Promise<{ used: Record<string, number>; unused: UnusedValues[] }> {
	const files = await findAssets(project.root, assetIdsIn(rows.map(({ values }) => values)));
	const used: Record<string, number> = {};
	const unused: UnusedValues[] = [];
	const visit = (fields: Field[], rows: SavedRow[], at: string) => {
		const names = new Set(rows.flatMap(({ values }) => Object.keys(values)));
		for (const name of names) {
			const filled = rows.filter(({ values }) => !isEmpty(values[name]));
			if (filled.length === 0) continue;
			const uses = new Set(filled.map(({ thing }) => thing)).size;
			const field = fields.find(({ handle }) => handle === name);
			if (field) {
				used[at + name] = uses;
				if (isStructure(field)) visit(field.fields, rowsInside(rows, field), `${at}${name}/`);
			} else if (/^[a-z][a-z0-9_]*$/.test(name) && !keptHandles.includes(name)) {
				const values = filled.map(({ values }) => values[name]);
				unused.push({
					path: at + name,
					uses,
					fields: fieldsFor(name, values, files, area),
				});
			}
		}
	};
	visit(fields, rows, '');
	return { used, unused };
}
