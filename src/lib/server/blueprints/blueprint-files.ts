import { boundErrors } from '../templates/templates.ts';
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { Document, isMap, isSeq, parseDocument, type Node, type YAMLMap, type YAMLSeq } from 'yaml';
import { z } from 'zod';
import {
	labelFrom,
	labelOf,
	ownerAreas,
	type BlueprintArea,
	type BlueprintDraft,
	type OwnerArea,
	type RawField,
	type RawSection,
} from '../../blueprint-draft.ts';
import { ANY_CONTAINER } from '../../asset-types.ts';
import { isGroup, findLoop, sourcesOf, type RuleGroup } from '../../conditions.ts';
import { CONTENT, infoOf, plainSections, plainTabs, type FieldError } from '../../field-types.ts';
import { formInside, isStructure } from '../../structure.ts';
import {
	blueprintSchema,
	fieldsetSchema,
	keptHandles,
	knownSettings,
	menuSchema,
	reservedInside,
	settingsOf,
	type Blueprint,
	type Form,
} from './blueprint-schema.ts';
import {
	completeEntry,
	completeItem,
	completeSet,
	completeTerm,
	entryBlueprintPath,
	expand,
	fieldsetPath,
	fieldsetsIn,
	globalBlueprintPath,
	menuBlueprintPath,
	NestingError,
	taxonomyBlueprintPath,
	withComponents,
} from './blueprint-read.ts';
import { defaultProblem, isEmpty } from './field-checks.ts';
import { listContainers } from '../assets/assets.ts';
import { listCollections } from '../storage/collections.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import type { Project } from '../content/entry-types.ts';
import { hashOf, inWriteQueue, writeAll } from '../storage/files.ts';
import { exists } from '../content/deleted-folders.ts';
import { PAGES } from '../../admin-path.ts';
import { GLOBAL_SETS, listSets, readSet } from '../globals/globals.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import type { Reviews } from '../content/reviews.ts';
import {
	blockedErrors,
	needsReview,
	planChange,
	reviewToken,
	type Changes,
	type Move,
	type Plan,
} from './schema-changes.ts';
import { listTaxonomies } from '../taxonomies/taxonomies.ts';
import type { Owner } from './blueprint-files-types.ts';

export class BlueprintNotFoundError extends Error {
	override name = 'BlueprintNotFoundError';
}
export class BlueprintChangedError extends Error {
	override name = 'BlueprintChangedError';
}

/** The person has to see what happens to saved content first. */
export class ReviewNeededError extends Error {
	override name = 'ReviewNeededError';
}

export async function findOwner(root: string, area: string, handle: string): Promise<Owner> {
	const missing = new BlueprintNotFoundError('Blueprint not found');
	const known = async (): Promise<Omit<Owner, 'area' | 'handle'> | undefined> => {
		if (area === 'collections') {
			const collection = (await listCollections(root)).find((c) => c.handle === handle);
			return (
				collection && {
					title: collection.title,
					path: entryBlueprintPath('', collection),
					collection,
				}
			);
		}
		if (area === 'taxonomies') {
			const taxonomy = (await listTaxonomies(root)).find((t) => t.handle === handle);
			return taxonomy && { title: taxonomy.title, path: taxonomyBlueprintPath('', handle) };
		}
		if (area === 'fieldsets') {
			if (!/^[a-z][a-z0-9_]*$/.test(handle)) return undefined;
			const isHere = await exists(fieldsetPath(root, handle));
			return isHere ? { title: labelFrom(handle), path: fieldsetPath('', handle) } : undefined;
		}
		if (area !== 'globals' && area !== 'navigation') return undefined;
		const set = await readSet(root, area === 'globals' ? GLOBAL_SETS : MENUS_KIND, handle);
		const path = area === 'globals' ? globalBlueprintPath : menuBlueprintPath;
		return set && { title: set.title, path: path('', handle) };
	};
	const found = await known();
	if (!found) throw missing;
	return { ...found, area: area as BlueprintArea, handle, path: found.path.replace(/^\//, '') };
}

/** Everything that has a blueprint of its own, in the order of the list. */
export async function listOwners(
	root: string,
): Promise<{ area: OwnerArea; handle: string; title: string }[]> {
	const byArea: Record<OwnerArea, { handle: string; title: string }[]> = {
		collections: await listCollections(root),
		taxonomies: await listTaxonomies(root),
		globals: await listSets(root, GLOBAL_SETS),
		navigation: await listSets(root, MENUS_KIND),
	};
	return ownerAreas.flatMap((area) =>
		byArea[area]
			.toSorted(
				(a, b) =>
					Number(b.handle === PAGES) - Number(a.handle === PAGES) ||
					a.title.localeCompare(b.title, 'en'),
			)
			.map(({ handle, title }) => ({ area, handle, title })),
	);
}

export const pathOf = (root: string, { path }: Owner) => `${root}/${path}`;
const fieldsKey = (area: BlueprintArea) => (area === 'navigation' ? 'item_fields' : 'fields');

/** The file, its version and its time. Undefined when it does not exist. */
export async function readText(
	path: string,
): Promise<{ text: string; version: string } | undefined> {
	try {
		const text = await readFile(path, 'utf8');
		return { text, version: hashOf(text) };
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
		throw error;
	}
}

/** With what the CMS adds to every blueprint of the kind. */
function complete(owner: Owner, raw: unknown): Blueprint {
	if (owner.area === 'navigation') {
		const { title, item_fields } = menuSchema.parse(raw);
		return { title, fields: completeItem(item_fields) };
	}
	if (owner.area === 'fieldsets') {
		const { title, ...inside } = fieldsetSchema.parse(raw);
		return { title, ...formInside(inside) };
	}
	const blueprint = blueprintSchema.parse(raw);
	if (owner.area === 'collections') {
		return completeEntry(blueprint, owner.collection!.route !== undefined);
	}
	return owner.area === 'globals' ? completeSet(blueprint) : completeTerm(blueprint);
}

export interface OpenBlueprint {
	draft: BlueprintDraft;
	/** With the fields of fieldsets in their places. */
	blueprint: Blueprint;
	/** The same with links to fieldsets only. */
	own: Blueprint;
	/** Undefined while there is no file. */
	version: string | undefined;
	yaml: string;
	/** Settings in the file that this version does not read. A nested field is `group/field`. */
	unknown: { handle: string; settings: string[] }[];
}

/** A fieldset already takes a level where it is used, and it cannot contain itself. */
export const trailOf = ({ area, handle }: Pick<Owner, 'area' | 'handle'>) =>
	area === 'fieldsets' ? [handle] : [];

const toRaw = (value: unknown): Record<string, unknown> =>
	typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/** `draft` has the settings of the file, the parsed blueprint what they mean. */
export async function openBlueprint(root: string, owner: Owner): Promise<OpenBlueprint> {
	const file = await readText(pathOf(root, owner));
	const text = file?.text ?? '';
	try {
		const { blueprint: own, ...rest } = open(owner, text);
		const expanded = await expand(own.fields, fieldsetsIn(root), trailOf(owner));
		const fields = withComponents(root, expanded);
		return { ...rest, own, blueprint: { ...own, fields }, version: file?.version, yaml: text };
	} catch (error) {
		const reason = error instanceof z.ZodError ? z.prettifyError(error) : String(error);
		throw new Error(`Invalid file ${pathOf(root, owner)}\n${reason}`, { cause: error });
	}
}

function open(owner: Owner, text: string) {
	const document = parseDocument(text);
	if (document.errors[0]) throw document.errors[0];
	const raw = toRaw(document.toJS());
	const content = { title: owner.title, fields: [], ...raw };
	const blueprint = complete(owner, content);
	const own = (raw[fieldsKey(owner.area)] ?? []) as RawField[];
	const rawTabs = (
		owner.area === 'fieldsets'
			? [{ handle: CONTENT, sections: raw.sections ?? [] }]
			: (raw.tabs ?? [])
	) as { handle: string; sections?: { handle: string }[] }[];
	const rawSections = rawTabs.flatMap(({ sections }) => sections ?? []);
	const draft: BlueprintDraft = {
		title: blueprint.title,
		tabs: blueprint.tabs?.map((tab) => ({
			...rawTabs.find(({ handle }) => handle === tab.handle),
			handle: tab.handle,
			label: tab.label,
			sections: tab.sections.map((section) => ({
				...rawSections.find(({ handle }) => handle === section.handle),
				...section,
			})),
		})),
		fields: blueprint.fields.map(
			({ handle }) => own.find((field) => field.handle === handle) ?? systemField(handle),
		),
		...(owner.area === 'navigation' && { max_depth: menuSchema.parse(content).max_depth }),
	};
	return { draft, blueprint, unknown: unknownIn(own) };
}

const unknownIn = (fields: RawField[], prefix = ''): OpenBlueprint['unknown'] =>
	fields.flatMap((field) => {
		const known = settingsOf(field.type);
		const settings = Object.keys(field).filter((name) => known && !known.has(name));
		const handle = `${prefix}${field.handle}`;
		return [
			...(settings.length > 0 ? [{ handle, settings }] : []),
			...unknownIn(field.fields ?? [], `${handle}/`),
		];
	});

const systemField = (handle: string): RawField => ({ handle, type: 'text', required: true });

/** Handles that a new field of the owner cannot have. */
export const reservedHandles = (area: BlueprintArea): string[] => [
	...keptHandles,
	'constructor',
	...(area === 'collections' ? ['parent', 'seo', 'editor'] : []),
	...(area === 'navigation' ? ['id', 'link', 'order', 'items'] : []),
];

/** Mistakes that the schema of one field does not see. */
export async function checkBlueprint(
	root: string,
	owner: Owner,
	before: Blueprint,
	after: Blueprint,
): Promise<FieldError[]> {
	const containers = new Set((await listContainers(root)).map(({ handle }) => handle));
	const taxonomies = new Set((await listTaxonomies(root)).map(({ handle }) => handle));
	const collections = new Set((await listCollections(root)).map(({ handle }) => handle));
	const isInside = owner.area === 'fieldsets';
	const known = { containers, taxonomies, collections };
	const errors = checkForm(before, after, isInside, owner.area, known);
	const editorOf = ({ fields }: Blueprint) => fields.find(({ type }) => type === 'visual_editor');
	const editor = editorOf(before);
	if (owner.area === 'collections' && owner.handle === PAGES && editor && !editorOf(after)) {
		const message = `Pages always have ${editor.label}. It cannot be removed.`;
		errors.push({ handle: `${editor.handle}.handle`, message });
	}
	return errors;
}

type Known = Record<'containers' | 'taxonomies' | 'collections', ReadonlySet<string>>;

function checkForm(
	before: Form,
	after: Form,
	/** Of a group, a repeater or a fieldset. */
	isInside: boolean,
	area: BlueprintArea,
	known: Known,
): FieldError[] {
	const { containers, taxonomies, collections } = known;
	const errors: FieldError[] = [];
	const add = (handle: string, setting: string, message: string) =>
		errors.push({ handle: `${handle}.${setting}`, message });
	const previous = new Map(before.fields.map((field) => [field.handle, field]));
	const byHandle = new Map(after.fields.map((field) => [field.handle, field]));
	const sections = after.tabs?.flatMap((tab) => tab.sections) ?? [];
	const isFlat = after.tabs === undefined;
	const reserved = isInside ? reservedInside : reservedHandles(area);

	const checkRules = (place: string, group: RuleGroup) => {
		for (const rule of group.rules) {
			if (isGroup(rule)) {
				checkRules(place, rule);
				continue;
			}
			const source = byHandle.get(rule.field);
			if (!source || !(source.type === 'unsupported' || infoOf(source.type)?.hasValue)) {
				add(place, 'conditions', `A condition uses the field “${rule.field}”, which is not here.`);
			}
			const needsNothing = rule.operator === 'empty' || rule.operator === 'not_empty';
			const isList = rule.operator === 'one_of' || rule.operator === 'none_of';
			const { value } = rule;
			if (!needsNothing && (value === undefined || value === '' || (isList && isEmpty(value)))) {
				add(place, 'conditions', 'A condition has no value to compare with.');
			}
		}
	};

	for (const field of after.fields) {
		const { handle, label } = field;
		const old = previous.get(handle);
		// `editor` is kept for the only field that it fits.
		const isEditor = field.type === 'visual_editor';
		if (!old && reserved.includes(handle) && !(isEditor && handle === 'editor')) {
			add(handle, 'handle', `“${handle}” is kept by the CMS. Use another handle.`);
		}
		if (isDeepStrictEqual(old, field)) {
			// Written by hand earlier. Another change must still be possible.
			field.conditions?.forEach((condition) => checkRules(handle, condition));
			continue;
		}
		if (area === 'taxonomies' && field.type !== 'text' && field.type !== 'textarea') {
			add(handle, 'type', 'A term has only Text and Textarea fields.');
		}
		if (field.system && (field.visibility ?? 'editable') !== 'editable') {
			add(handle, 'visibility', `${label} is always editable.`);
		}
		if (field.conditions?.length && (field.system || isFlat)) {
			add(handle, 'conditions', `${label} cannot have conditions.`);
		}
		field.conditions?.forEach((condition) => checkRules(handle, condition));
		const problem = defaultProblem(field);
		if (problem) add(handle, 'default', problem);
		const isClosed = field.visibility === 'hidden' || field.visibility === 'readonly';
		if (isClosed && field.required && isEmpty(field.default) && !field.default_from) {
			add(handle, 'visibility', `Nobody could fill in ${label}. Give it a default value.`);
		}
		if (isInside && field.type === 'text' && field.unique) {
			add(handle, 'unique', 'Only a field of the entry itself can be unique.');
		}
		if (isInside && !field.localizable) {
			const message = 'Only a field of the entry itself can be the same in all locales.';
			add(handle, 'localizable', message);
		}
		// Fields of a fieldset are checked where they are edited.
		if (isStructure(field) && field.fieldset === undefined) {
			const form = old && isStructure(old) ? formInside(old) : { fields: [] };
			for (const inner of checkForm(form, formInside(field), true, area, known)) {
				errors.push({ handle: `${handle}/${inner.handle}`, message: inner.message });
			}
		}
		if (isEditor) {
			const isMany = after.fields.some((one) => one !== field && one.type === field.type);
			if (isInside || area !== 'collections') {
				add(handle, 'type', 'Only a collection has a Visual Editor, outside of its groups.');
			} else if (!byHandle.get('slug')?.system) {
				add(handle, 'type', 'A Visual Editor needs a page. Give the collection a route first.');
			} else if (isMany) add(handle, 'type', 'There is already a Visual Editor here.');
		}
		if (
			field.type === 'assets' &&
			field.container !== ANY_CONTAINER &&
			!containers.has(field.container)
		) {
			add(handle, 'container', 'Choose a container');
		}
		if (field.type === 'taxonomy' && !taxonomies.has(field.taxonomy)) {
			add(handle, 'taxonomy', 'Choose a taxonomy');
		}
		if (field.type === 'entries' && !field.collections.every((one) => collections.has(one))) {
			add(handle, 'collections', 'Choose a collection');
		}
		if (field.type === 'color' && field.custom === false && !field.palette?.length) {
			add(handle, 'palette', 'Add a color to choose from');
		}
	}
	for (const section of sections) {
		section.conditions?.forEach((condition) => checkRules(`section:${section.handle}`, condition));
	}
	const placed = after.fields.filter(({ system }) => !system);
	const loop = findLoop(placed, sections);
	if (loop) {
		const names = loop.map((handle) => byHandle.get(handle)?.label ?? handle);
		const message =
			loop.length === 2
				? `${names[0]} depends on itself.`
				: `${names[0]} depends on ${names[1]}, which already depends on ${names[0]}.`;
		const own = byHandle.get(loop[0]!)!;
		const place = own.conditions?.some((one) => sourcesOf(one).includes(loop[1]!))
			? own.handle
			: `section:${own.section ?? sections[0]?.handle}`;
		add(place, 'conditions', message);
	}
	return errors;
}

const plainJs = (node: unknown, document: Document): unknown =>
	(node as Node | undefined)?.toJS?.(document) ?? node;

/** Changes only the settings that are different, so comments and the order of the rest stay. */
function writeSettings(
	document: Document,
	map: YAMLMap,
	next: Record<string, unknown>,
	/** Only these are the business of the builder. */
	owned: (name: string) => boolean,
) {
	const names = map.items.map(({ key }) => String(plainJs(key, document)));
	for (const name of names) {
		if (owned(name) && next[name] === undefined) map.delete(name);
	}
	for (const [name, value] of Object.entries(next)) {
		if (!owned(name) || value === undefined) continue;
		if (isDeepStrictEqual(plainJs(map.get(name, true), document), value)) continue;
		const node = document.createNode(value, { flow: map.flow === true });
		map.set(name, node);
	}
}

/** Puts the items in the order of `next`. An item of the file is found by its handle. */
function writeItems(
	document: Document,
	parent: YAMLMap,
	key: string,
	next: { handle: string }[],
	write: (map: YAMLMap, item: Record<string, unknown>) => void,
) {
	let list = parent.get(key, true) as unknown;
	if (!isSeq(list)) {
		list = document.createNode([]);
		(list as YAMLSeq).flow = false;
		parent.set(key, list);
	}
	const sequence = list as YAMLSeq;
	const known = new Map<string, unknown>();
	for (const item of sequence.items) {
		const { handle } = toRaw(plainJs(item, document));
		if (!known.has(String(handle))) known.set(String(handle), item);
	}
	const isFlow = isMap(sequence.items[0]) && sequence.items[0].flow === true;
	sequence.items = next.map((item) => {
		const { handle } = item;
		const own = known.get(handle);
		const raw = item as Record<string, unknown>;
		if (isMap(own)) {
			write(own, raw);
			return own;
		}
		// An alias of another part of the file stays while nothing in it changes.
		if (own && isDeepStrictEqual(plainJs(own, document), raw)) return own;
		const map = document.createNode(own ? plainJs(own, document) : { handle }) as YAMLMap;
		const isShort = Object.values(raw).every((value) => typeof value !== 'object');
		if (isFlow && isShort) map.flow = true;
		write(map, raw);
		return map;
	});
	if (sequence.items.length > 0 && sequence.flow && !isFlow) sequence.flow = false;
}

/** Nested fields that are already in the file keep their comments too. */
function writeField(document: Document, map: YAMLMap, raw: Record<string, unknown>) {
	const { fields } = raw;
	const isKept = Array.isArray(fields) && isSeq(map.get('fields', true));
	if (Array.isArray(fields) && fields.length > 0) map.flow = false;
	writeSettings(document, map, raw, (name) =>
		name === 'fields' ? !isKept : knownSettings.has(name),
	);
	if (isKept) {
		writeItems(document, map, 'fields', fields as RawField[], (item, inner) =>
			writeField(document, item, inner),
		);
	}
}

/** The text of the file with the changes of `draft`. The same text when nothing changed. */
export function writeYaml(owner: Owner, text: string, draft: BlueprintDraft): string {
	const document: Document = parseDocument(text);
	const map = isMap(document.contents) ? document.contents : document.createNode({});
	document.contents = map;
	const { draft: before } = open(owner, text);
	if (isDeepStrictEqual(clean(before), clean(draft))) return text;

	writeSettings(
		document,
		map,
		{ title: draft.title, max_depth: draft.max_depth },
		(name) =>
			(name === 'title' && (draft.title !== before.title || !map.has('title'))) ||
			(name === 'max_depth' && draft.max_depth !== before.max_depth),
	);
	const isFieldset = owner.area === 'fieldsets';
	const plain = isFieldset
		? formInside({ fields: [], sections: plainSections() }).tabs
		: plainTabs(owner.area === 'collections');
	const isPlain = isDeepStrictEqual(clean(draft.tabs), clean(plain));
	if (draft.tabs && (map.has(isFieldset ? 'sections' : 'tabs') || !isPlain)) {
		const settings = new Set(['handle', 'label', 'instructions', 'conditions']);
		const own = (name: string) => settings.has(name);
		const withLabel = (part: YAMLMap, item: Record<string, unknown>) => {
			const isUsual = !part.has('label') && item.label === labelFrom(String(item.handle));
			return isUsual ? { ...item, label: undefined } : item;
		};
		// A section can move to another tab with what the CMS does not know about it.
		const rawSections = new Map(
			before.tabs?.flatMap(({ sections }) => sections).map((one) => [one.handle, one]),
		);
		const writeSections = (parent: YAMLMap, sections: RawSection[]) =>
			writeItems(document, parent, 'sections', sections, (section, item) => {
				const saved = toRaw(rawSections.get(String(item.handle)));
				const moved = withLabel(section, { ...saved, ...item });
				writeSettings(document, section, moved, (name) => own(name) || name in saved);
			});
		if (isFieldset) writeSections(map, draft.tabs[0]?.sections ?? []);
		else {
			writeItems(document, map, 'tabs', draft.tabs, (tab, raw) => {
				writeSettings(document, tab, withLabel(tab, raw), own);
				writeSections(tab, raw.sections as RawSection[]);
			});
		}
	}

	const key = fieldsKey(owner.area);
	const inFile = new Set(
		((toRaw(document.toJS())[key] ?? []) as RawField[]).map(({ handle }) => handle),
	);
	// What the CMS adds itself is written only when a person changed it.
	const isAdded = (field: RawField) =>
		!inFile.has(field.handle) &&
		before.fields.some((old) => old.handle === field.handle) &&
		isDeepStrictEqual(clean(field), clean(systemField(field.handle)));
	const orderOf = (fields: RawField[]) => fields.map(({ handle }) => handle);
	const keepsOrder = orderOf(before.fields).every(
		(handle, index) => orderOf(draft.fields)[index] === handle,
	);
	const fields = draft.fields.filter((field) => !(keepsOrder && isAdded(field)));
	writeItems(document, map, key, fields, (item, raw) => writeField(document, item, raw));
	return document.toString({ lineWidth: 0 });
}

/** The same file with the new handles, so a field keeps its comments and unknown settings. */
function renameFields(owner: Owner, text: string, moves: readonly Move[]): string {
	if (moves.length === 0) return text;
	const document = parseDocument(text);
	const visit = (list: unknown, at: string) => {
		if (!isSeq(list)) return;
		const handleIn = (item: unknown) => String(toRaw(plainJs(item, document)).handle);
		const moveOf = (item: unknown) => moves.find(({ from }) => from === at + handleIn(item));
		const targets = list.items.flatMap((item) => moveOf(item)?.to ?? []);
		// A removed field gives its handle to the one that takes it.
		list.items = list.items.filter((item) => moveOf(item) || !targets.includes(handleIn(item)));
		list.items = list.items.map((item) => {
			// An alias would rename the field in its other place too.
			const map = isMap(item) ? item : document.createNode(plainJs(item, document));
			if (!isMap(map)) return item;
			visit(map.get('fields', true), `${at}${handleIn(item)}/`);
			const move = moveOf(item);
			if (move) map.set('handle', move.to);
			return isMap(item) || move ? map : item;
		});
	};
	if (isMap(document.contents)) visit(document.contents.get(fieldsKey(owner.area), true), '');
	return document.toString({ lineWidth: 0 });
}

/** What a field of a file and a field of a draft both have. */
interface Placed {
	handle: string;
	fields?: readonly Placed[];
}

/** Names from a request: each move has to go from a field of the file to one of the draft. */
function findWrongMoves(
	before: readonly Placed[],
	after: readonly Placed[],
	moves: readonly Move[],
): FieldError[] {
	const at = (fields: readonly Placed[], path: string[]): Placed | undefined => {
		const [handle, ...rest] = path;
		const field = fields.find((one) => one.handle === handle);
		return field && rest.length > 0 ? at(field.fields ?? [], rest) : field;
	};
	const targets = new Set<string>();
	return moves.flatMap(({ from, to }) => {
		const old = from.split('/');
		const parts = old.map((handle, index) => {
			const path = old.slice(0, index + 1).join('/');
			return moves.find((move) => move.from === path)?.to ?? handle;
		});
		const target = parts.join('/');
		const isTwice = targets.has(target);
		targets.add(target);
		if (at(before, old) && at(after, parts) && !isTwice && old.at(-1) !== to) return [];
		return [{ handle: `${target}.handle`, message: `“${from}” cannot become “${to}”.` }];
	});
}

/** Without settings that are undefined: JSON does not have them. */
const clean = (value: unknown): unknown =>
	value === undefined ? undefined : JSON.parse(JSON.stringify(value));

export interface CheckedBlueprint {
	/** Everything that stops the save. */
	errors: FieldError[];
	/** What the change does to saved content. */
	changes: Changes;
	/** What is written together with the blueprint. */
	plans: Plan[];
	/** Of `changes`. A save that touches saved content has to bring it back. */
	reviewed: string;
	/** Undefined while the settings cannot be read. */
	blueprint: Blueprint | undefined;
	/** The same with links to fieldsets only. */
	own?: Blueprint;
	yaml: string;
}
type CheckDraft = (
	project: Project,
	owner: Owner,
	draft: BlueprintDraft,
	moves: readonly Move[],
) => Promise<CheckedBlueprint>;

/** The first handle that two fields of one place have. */
function findTwice(fields: RawField[], prefix = ''): { place: string; label: string } | undefined {
	const seen = new Map<string, RawField>();
	for (const field of fields) {
		const { handle } = field;
		const place = `${prefix}${handle}`;
		const first = seen.get(handle);
		if (first) return { place, label: labelOf(first) };
		seen.set(handle, field);
		const inside = findTwice(field.fields ?? [], `${place}/`);
		if (inside) return inside;
	}
	return undefined;
}

/** `billing/city.label` for an error at `fields.0.fields.2.label`. */
function placeOf(path: readonly PropertyKey[], fields: RawField[]): string | undefined {
	const [index, ...rest] = path;
	const field = fields[Number(index)];
	if (!field) return undefined;
	const inside = rest[0] === 'fields' ? placeOf(rest.slice(1), field.fields ?? []) : undefined;
	return inside ? `${field.handle}/${inside}` : `${field.handle}.${rest.join('.') || 'handle'}`;
}

/** Everything that would stop `saveBlueprint` now. Writes nothing. */
export async function checkDraft(
	project: Project,
	owner: Owner,
	draft: BlueprintDraft,
	moves: readonly Move[] = [],
): Promise<CheckedBlueprint> {
	const { root } = project;
	const { blueprint: before, yaml: text, draft: old } = await openBlueprint(root, owner);
	// With the fields of fieldsets: a group that is detached now can rename them too.
	const errors = findWrongMoves(before.fields, draft.fields, moves);
	const nothing = { blueprint: undefined, changes: new Map(), plans: [], reviewed: '' };
	if (errors.length > 0) return { ...nothing, errors, yaml: text };
	const handles = draft.fields.map(({ handle }) => handle);
	const twice = findTwice(draft.fields);
	if (twice) {
		// The file finds a field by its handle, so this has to be right first.
		const message = `“${twice.label}” already uses this handle.`;
		const errors = [{ handle: `${twice.place}.handle`, message }];
		return { ...nothing, errors, yaml: text };
	}
	const isSystem = (handle: string) =>
		before.fields.some((field) => field.handle === handle && field.system);
	for (const { handle, label } of old.fields.map((field) => ({
		handle: field.handle,
		label: labelOf(field),
	}))) {
		if (isSystem(handle) && !handles.includes(handle)) {
			errors.push({ handle: `${handle}.handle`, message: `${label} cannot be removed.` });
		}
	}
	const yaml = writeYaml(owner, renameFields(owner, text, moves), draft);
	const raw = toRaw(parseDocument(yaml).toJS());
	let own: Blueprint;
	let after: Blueprint;
	try {
		own = complete(owner, { title: owner.title, fields: [], ...raw });
		const fields = await expand(own.fields, fieldsetsIn(root), trailOf(owner));
		after = { ...own, fields: withComponents(root, fields) };
	} catch (error) {
		if (error instanceof NestingError) {
			const message = `${error.message}.`;
			errors.push({ handle: `${error.place.join('/')}.fieldset`, message });
			return { ...nothing, errors, yaml };
		}
		if (!(error instanceof z.ZodError)) throw error;
		const fields = (raw[fieldsKey(owner.area)] ?? []) as RawField[];
		for (const { path, message } of error.issues) {
			const [part, ...rest] = path;
			const place = part === 'fields' || part === 'item_fields' ? placeOf(rest, fields) : undefined;
			errors.push({
				handle: place ?? String(part ?? 'title'),
				message: usualMessage(message),
			});
		}
		return { ...nothing, errors, yaml };
	}
	errors.push(...(await checkBlueprint(root, owner, before, after)));
	errors.push(...(await boundErrors(project, owner, before.fields, after.fields)));
	const plan = await planChange(project, owner, before, after, moves);
	const { changes } = plan;
	errors.push(...blockedErrors(owner, changes));
	const reviewed = reviewToken(yaml, moves, changes);
	return { errors, blueprint: after, own, yaml, changes, plans: [plan], reviewed };
}

const usualMessage = (message: string) =>
	message.startsWith('Invalid') || message.startsWith('Too') ? 'Check this setting' : message;

interface SaveRequest {
	draft: BlueprintDraft;
	/** The version that the person opened. Undefined: there was no file. */
	seen: string | undefined;
	moves: readonly Move[];
	/** `reviewed` of the check that the person saw. */
	reviewed: string | undefined;
}
/** Values and their blueprint change together, or nothing does. The blueprint is the last file. */
export function saveBlueprint(
	project: Project,
	area: string,
	handle: string,
	{ draft, seen, moves, reviewed }: SaveRequest,
	check: CheckDraft,
	reviews: Pick<Reviews, 'rewrite'>,
): Promise<void> {
	return inWriteQueue(async () => {
		const owner = await findOwner(project.root, area, handle);
		const path = pathOf(project.root, owner);
		const file = await readText(path);
		if (file?.version !== seen) throw new BlueprintChangedError('The blueprint changed');
		const checked = await check(project, owner, draft, moves);
		const { errors, yaml, changes, plans } = checked;
		if (errors.length > 0) throw new InvalidFieldsError(errors);
		if (needsReview(changes) && reviewed !== checked.reviewed) {
			throw new ReviewNeededError('The change touches saved content');
		}
		const edits = plans.flatMap(({ edits }) => edits);
		const own = yaml === file?.text ? [] : [{ path, version: seen, text: yaml }];
		await writeAll([...edits, ...own], () => {
			if (needsReview(changes)) reviews.rewrite(plans.flatMap(({ review }) => review ?? []));
		});
	});
}
