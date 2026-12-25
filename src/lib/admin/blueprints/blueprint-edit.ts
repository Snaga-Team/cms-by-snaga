import type {
	BlueprintDraft,
	RawField,
	RawFieldset,
	RawSection,
	RawTab,
} from '../../blueprint-draft.ts';
import { isNested, labelFrom, labelOf, levelsIn, trailTo } from '../../blueprint-draft.ts';
import { findLoop, isGroup, type Condition, type RuleGroup } from '../../conditions.ts';
import { MAX_DEPTH } from '../../structure.ts';
import {
	CONTENT,
	MAIN,
	plainSections,
	fieldTypes,
	infoOf,
	sectionOf,
	SIDEBAR,
	type FieldType,
} from '../../field-types.ts';
import type { BlueprintView } from '../../server/blueprints/blueprint-types.ts';
import type { Move } from '../../server/blueprints/schema-changes.ts';
import { handleFrom } from '../handle-from.ts';

/** The place of all fields of an owner without tabs. */
export const FLAT = '';

export interface Card {
	/** Stays while the handle changes. */
	key: string;
	/** The handle in the file. Undefined until the first save. */
	saved: string | undefined;
	/** The person wrote the handle, so it does not follow the label. */
	ownHandle: boolean;
	/** The file names the section. Otherwise the first one is not written. */
	placed: boolean;
	field: RawField;
	/** The handle changed, but saved values stay under the old one. Otherwise they move with it. */
	leavesValues?: boolean | undefined;
	/** Its fields after they were edited: they remember which ones the file has. */
	inside?: Layout | undefined;
}
/** The working copy. Every function here gives a new one. */
export interface Layout {
	title: string;
	/** Empty for an owner without tabs. */
	tabs: RawTab[];
	cards: Card[];
	maxDepth: number | undefined;
	/** Handles of tabs and sections that are not saved: they get a name of their own on Save. */
	fresh: string[];
	/** Makes keys of new things. */
	next: number;
}

/** `saved`: handles that the file has. Without it all of them. */
export function load(draft: BlueprintDraft, saved?: readonly string[]): Layout {
	const tabs = draft.tabs ?? [];
	return {
		title: draft.title,
		tabs,
		maxDepth: draft.max_depth,
		fresh: [],
		next: 1,
		cards: draft.fields.map((field) => ({
			key: field.handle,
			saved: !saved || saved.includes(field.handle) ? field.handle : undefined,
			ownHandle: true,
			placed: field.section !== undefined,
			field: { ...tidy(field), section: tabs.length > 0 ? sectionOf(tabs, field) : FLAT },
		})),
	};
}

/** Fields of a group or a repeater as a layout of their own, with one tab. */
export function loadInside(field: RawField, saved: readonly string[]): Layout {
	const sections = (field.sections?.length ? field.sections : plainSections()).map(
		(section) => ({ ...section, label: section.label ?? labelFrom(section.handle) }) as RawSection,
	);
	const tabs = [{ handle: CONTENT, label: 'Content', sections }];
	return load({ title: labelOf(field), tabs, fields: field.fields ?? [] }, saved);
}
/** Puts the layout back into its field. What did not change stays as it was written. */
export function putInside(field: RawField, { tabs, fields }: BlueprintDraft): RawField {
	const sections = (tabs?.[0]?.sections ?? []).map((section) => {
		const before = field.sections?.find(({ handle }) => handle === section.handle);
		const { label, ...rest } = section;
		const isUnnamed = before && before.label === undefined && label === labelFrom(section.handle);
		return (isUnnamed ? rest : section) as RawSection;
	});
	const [first] = sections;
	const isPlain =
		sections.length === 1 &&
		first!.handle === MAIN &&
		first!.label === plainSections()[0]!.label &&
		Object.values(first!).filter((value) => value !== undefined).length === 2;
	const { sections: before, ...rest } = field;
	return { ...rest, fields, ...((before || !isPlain) && { sections }) } as RawField;
}
/** In the order that the builder writes, so opening a group is not an edit. */
const tidy = (field: RawField): RawField =>
	isNested(field) && field.fields ? putInside(field, emit(loadInside(field, [])).draft) : field;

export const sectionsOf = ({ tabs }: Pick<Layout, 'tabs'>): RawSection[] =>
	tabs.flatMap(({ sections }) => sections);
export const cardsIn = ({ cards }: Layout, section: string) =>
	cards.filter(({ field }) => field.section === section);
export const tabOf = ({ tabs }: Layout, section: string) =>
	tabs.find(({ sections }) => sections.some(({ handle }) => handle === section));

export const unique = (base: string, taken: readonly string[]) => {
	if (!taken.includes(base)) return base;
	for (let number = 2; ; number++) {
		if (!taken.includes(`${base}_${number}`)) return `${base}_${number}`;
	}
};
const named = (label: string, fallback: string) => {
	const handle = handleFrom(label).replace(/^[^a-z]+/, '');
	return handle || fallback;
};

/** What goes to the server. `renamed`: the handles that new tabs and sections got. */
export function emit(layout: Layout): { draft: BlueprintDraft; renamed: Map<string, string> } {
	const { tabs, cards, title, maxDepth, fresh } = layout;
	const renamed = new Map<string, string>();
	const rename = (items: { handle: string; label: string }[], fallback: string) => {
		const taken = items.map(({ handle }) => handle).filter((handle) => !fresh.includes(handle));
		for (const { handle, label } of items) {
			if (!fresh.includes(handle)) continue;
			const next = unique(named(label, fallback), taken);
			taken.push(next);
			renamed.set(handle, next);
		}
	};
	rename(tabs, 'tab');
	rename(sectionsOf(layout), 'section');
	const nameOf = (handle: string) => renamed.get(handle) ?? handle;
	const first = sectionsOf(layout)[0]?.handle;
	const order = new Map(sectionsOf(layout).map(({ handle }, index) => [handle, index]));
	return {
		renamed,
		draft: {
			title: title.trim(),
			...(maxDepth !== undefined && { max_depth: maxDepth }),
			...(tabs.length > 0 && {
				tabs: tabs.map((tab) => ({
					...tab,
					handle: nameOf(tab.handle),
					sections: tab.sections.map((section) => ({
						...section,
						handle: nameOf(section.handle),
					})),
				})),
			}),
			fields: cards
				.map(({ field, placed }, index) => {
					const { section = FLAT, ...rest } = field;
					const isWritten = section !== FLAT && (placed || section !== first);
					return {
						place: order.get(section) ?? 0,
						index,
						field: { ...rest, ...(isWritten && { section: nameOf(section) }) } as RawField,
					};
				})
				// As the form shows them, so the file reads in the same order.
				.sort((a, b) => a.place - b.place || a.index - b.index)
				.map(({ field }) => field),
		},
	};
}

/** After a save: what was new is not any more. `saved`: handles in the file. Edits made meanwhile stay. */
export function settle(
	layout: Layout,
	renamed: ReadonlyMap<string, string>,
	saved: string[],
): Layout {
	const nameOf = (handle: string) => renamed.get(handle) ?? handle;
	return {
		...layout,
		fresh: layout.fresh.filter((handle) => !renamed.has(handle)),
		tabs: layout.tabs.map((tab) => ({
			...tab,
			handle: nameOf(tab.handle),
			sections: tab.sections.map((section) => ({ ...section, handle: nameOf(section.handle) })),
		})),
		cards: layout.cards.map((card) => ({
			...card,
			saved: saved.includes(card.field.handle) ? card.field.handle : undefined,
			leavesValues: undefined,
			inside: undefined,
			field: { ...card.field, section: nameOf(card.field.section ?? FLAT) },
		})),
	};
}

/** The order of settings and those without a value do not matter. */
export function sameDraft(a: BlueprintDraft, b: BlueprintDraft): boolean {
	const plain = (_: string, value: unknown) =>
		typeof value === 'object' && value !== null && !Array.isArray(value)
			? Object.fromEntries(Object.entries(value).sort(([one], [two]) => (one < two ? -1 : 1)))
			: value;
	return JSON.stringify(a, plain) === JSON.stringify(b, plain);
}

const withCards = (layout: Layout, cards: Card[]): Layout => ({ ...layout, cards });

export function patchField(layout: Layout, key: string, patch: Partial<RawField>): Layout {
	return withCards(
		layout,
		layout.cards.map((card) =>
			card.key === key
				? {
						...card,
						field: { ...card.field, ...patch } as RawField,
						// Other fields came instead of those that were edited.
						inside: 'fields' in patch || 'fieldset' in patch ? undefined : card.inside,
					}
				: card,
		),
	);
}

function renameSource<T extends RuleGroup>(group: T, from: string, to: string): T {
	return {
		...group,
		rules: group.rules.map((rule) => {
			if (isGroup(rule)) return renameSource(rule, from, to);
			return rule.field === from ? { ...rule, field: to } : rule;
		}),
	};
}
/** Conditions of other fields follow the new handle. */
export function renameField(layout: Layout, key: string, handle: string): Layout {
	const from = layout.cards.find((card) => card.key === key)?.field.handle;
	if (from === undefined || from === handle) return layout;
	const isAmbiguous = layout.cards.some((card) => card.key !== key && card.field.handle === from);
	const follow = <T extends { conditions?: Condition[] }>(item: T): T =>
		item.conditions && from !== '' && !isAmbiguous
			? { ...item, conditions: item.conditions.map((one) => renameSource(one, from, handle)) }
			: item;
	return {
		...layout,
		tabs: layout.tabs.map((tab) => ({ ...tab, sections: tab.sections.map(follow) })),
		cards: layout.cards.map((card) => ({
			...card,
			field: follow(card.key === key ? { ...card.field, handle } : card.field),
		})),
	};
}

/** The handle of a new field follows the label until the person writes it. */
export function setLabel(
	layout: Layout,
	key: string,
	label: string,
	taken: readonly string[],
): Layout {
	const next = patchField(layout, key, { label });
	const card = layout.cards.find((one) => one.key === key);
	if (!card || card.saved !== undefined || card.ownHandle) return next;
	const others = layout.cards.filter((one) => one.key !== key).map(({ field }) => field.handle);
	return renameField(next, key, unique(named(label, card.field.type), [...others, ...taken]));
}
export function setHandle(layout: Layout, key: string, handle: string): Layout {
	const next = renameField(layout, key, handle);
	return withCards(
		next,
		next.cards.map((card) => (card.key === key ? { ...card, ownHandle: handle !== '' } : card)),
	);
}

interface Taken {
	reserved: string[];
	/** Values without a field in this place. */
	unused: { path: string }[];
}
/** Handles that the CMS does not suggest. A person can still choose one with unused values. */
export const takenBy = ({ reserved, unused }: Taken) => [
	...reserved,
	...unused.map(({ path }) => path),
];

/** Why the handle of a field does not work, and one that does. */
export function handleProblem(
	{ cards }: Layout,
	{ key, saved, field }: Card,
	view: Taken,
): { message: string; suggestion: string } | undefined {
	const { handle } = field;
	const others = cards.filter((card) => card.key !== key);
	const own = others.find((card) => card.field.handle === handle);
	const suggestion = unique(named(labelOf(field), field.type), [
		...others.map((card) => card.field.handle),
		...takenBy(view),
	]);
	if (own && handle) {
		return { message: `${labelOf(own.field)} already uses this handle.`, suggestion };
	}
	if (saved === handle) return undefined;
	if (!/^[a-z][a-z0-9_]*$/.test(handle)) {
		return { message: 'Use lowercase letters, digits and _, starting with a letter.', suggestion };
	}
	if (view.reserved.includes(handle)) {
		return { message: `“${handle}” is kept by the CMS.`, suggestion };
	}
	return undefined;
}

type Fieldsets = readonly RawFieldset[];
export const fieldsetIn = (all: Fieldsets, handle: string | undefined) =>
	all.find((one) => one.handle === handle);

/** Why fields with so many levels cannot stand at this depth. */
export const depthProblem = (depth: number, levels: number) =>
	depth + levels > MAX_DEPTH ? `Fields nest at most ${MAX_DEPTH} levels deep.` : undefined;

/** Why the fieldset cannot be used here. `trail`: titles from it back to the open fieldset. */
export function insertProblem(
	all: Fieldsets,
	handle: string,
	place: { depth: number; fieldset: string | undefined },
): { message: string; trail: string[] } | undefined {
	const find = (one: string) => fieldsetIn(all, one);
	const title = (one: string) => find(one)?.title ?? one;
	const { fieldset } = place;
	const trail = fieldset === undefined ? undefined : trailTo(handle, fieldset, find);
	if (trail) {
		const message =
			trail.length === 1
				? `${title(handle)} cannot contain itself.`
				: `${title(handle)} already contains ${title(fieldset!)}.`;
		return { message, trail: [fieldset!, ...trail].map(title) };
	}
	const message = depthProblem(place.depth, 1 + levelsIn(find(handle)?.fields ?? [], find));
	return message ? { message, trail: [] } : undefined;
}

/** Settings that a type does not work without. */
function startOf(type: FieldType, { containers, taxonomies, collections }: Sources): object {
	switch (type) {
		case 'select':
		case 'radio':
		case 'checkboxes':
			return {
				options: [
					{ value: 'option_1', label: 'Option 1' },
					{ value: 'option_2', label: 'Option 2' },
				],
			};
		case 'assets':
			return { container: containers[0]?.handle ?? '', max: 1 };
		case 'taxonomy':
			return { taxonomy: taxonomies[0]?.handle ?? '' };
		case 'entries':
			return { collections: collections.slice(0, 1).map(({ handle }) => handle) };
		default:
			return {};
	}
}
type Sources = Pick<BlueprintView, 'containers' | 'taxonomies' | 'collections'>;

export function addField(
	layout: Layout,
	type: FieldType,
	section: string,
	view: Taken & Sources,
): { layout: Layout; key: string } {
	const key = `new:${layout.next}`;
	const { label } = fieldTypes[type];
	const taken = [...layout.cards.map(({ field }) => field.handle), ...takenBy(view)];
	const field: RawField = {
		handle: unique(named(label, type), taken),
		type,
		label,
		...startOf(type, view),
		section,
	};
	const card: Card = { key, saved: undefined, ownHandle: false, placed: false, field };
	return { layout: { ...layout, next: layout.next + 1, cards: [...layout.cards, card] }, key };
}

/** Adds the field as it is, before `before` or at the end of its section. */
export function insertField(
	layout: Layout,
	field: RawField,
	section: string,
	before?: string,
): { layout: Layout; key: string } {
	const key = `new:${layout.next}`;
	const card: Card = {
		key,
		saved: undefined,
		ownHandle: true,
		placed: false,
		field: { ...field, section },
	};
	const added = { ...layout, next: layout.next + 1, cards: [...layout.cards, card] };
	return { layout: moveFields(added, [key], section, before), key };
}

/** Puts the fields before `before`, or at the end of the section. Their order stays. */
export function moveFields(
	layout: Layout,
	keys: readonly string[],
	section: string,
	before?: string,
): Layout {
	const moved = layout.cards
		.filter(({ key }) => keys.includes(key))
		.map((card) => ({ ...card, field: { ...card.field, section } }));
	const rest = layout.cards.filter(({ key }) => !keys.includes(key));
	const index = before === undefined ? -1 : rest.findIndex(({ key }) => key === before);
	return withCards(layout, rest.toSpliced(index < 0 ? rest.length : index, 0, ...moved));
}

export function duplicateFields(
	layout: Layout,
	keys: readonly string[],
	view: Taken,
): { layout: Layout; keys: string[] } {
	let next = layout;
	const made: string[] = [];
	const originals = layout.cards.filter(({ key }) => keys.includes(key));
	for (const card of originals) {
		const key = `new:${next.next}`;
		const taken = [...next.cards.map(({ field }) => field.handle), ...takenBy(view)];
		const field: RawField = {
			...card.field,
			handle: unique(card.field.handle, taken),
			label: `${labelOf(card.field)} copy`,
		};
		const copy: Card = { key, saved: undefined, ownHandle: true, placed: false, field };
		const after = next.cards.findIndex((one) => one.key === (made.at(-1) ?? originals.at(-1)!.key));
		next = { ...next, next: next.next + 1, cards: next.cards.toSpliced(after + 1, 0, copy) };
		made.push(key);
	}
	return { layout: next, keys: made };
}

export const removeFields = (layout: Layout, keys: readonly string[]) =>
	withCards(
		layout,
		layout.cards.filter(({ key }) => !keys.includes(key)),
	);

const swap = <T>(items: readonly T[], index: number, by: 1 | -1): T[] => {
	const next = [...items];
	const to = index + by;
	if (index < 0 || to < 0 || to >= items.length) return next;
	next.splice(to, 0, ...next.splice(index, 1));
	return next;
};
const withTab = (layout: Layout, handle: string, change: (tab: RawTab) => RawTab): Layout => ({
	...layout,
	tabs: layout.tabs.map((tab) => (tab.handle === handle ? change(tab) : tab)),
});

export function addSection(layout: Layout, tab: string): { layout: Layout; handle: string } {
	const handle = `new:${layout.next}`;
	const section: RawSection = { handle, label: 'New section' };
	const next = withTab(layout, tab, (one) => ({ ...one, sections: [...one.sections, section] }));
	return {
		layout: { ...next, next: layout.next + 1, fresh: [...layout.fresh, handle] },
		handle,
	};
}
export const patchSection = (
	layout: Layout,
	handle: string,
	patch: Partial<RawSection>,
): Layout => ({
	...layout,
	tabs: layout.tabs.map((tab) => ({
		...tab,
		sections: tab.sections.map((section) =>
			section.handle === handle ? ({ ...section, ...patch } as RawSection) : section,
		),
	})),
});
export const moveSection = (layout: Layout, handle: string, by: 1 | -1): Layout =>
	withTab(layout, tabOf(layout, handle)?.handle ?? '', (tab) => ({
		...tab,
		sections: swap(
			tab.sections,
			tab.sections.findIndex((section) => section.handle === handle),
			by,
		),
	}));
export function sendSection(layout: Layout, handle: string, tab: string): Layout {
	const section = sectionsOf(layout).find((one) => one.handle === handle);
	if (!section || sectionProblem(layout, handle, 'move')) return layout;
	const without = dropSection(layout, handle);
	return withTab(without, tab, (one) => ({ ...one, sections: [...one.sections, section] }));
}
const dropSection = (layout: Layout, handle: string): Layout => ({
	...layout,
	tabs: layout.tabs.map((tab) => ({
		...tab,
		sections: tab.sections.filter((section) => section.handle !== handle),
	})),
});
export const removeSection = (layout: Layout, handle: string): Layout =>
	sectionProblem(layout, handle, 'remove') ? layout : dropSection(layout, handle);
/** Why the section cannot leave its tab. */
export function sectionProblem(
	layout: Layout,
	handle: string,
	action: 'move' | 'remove',
): string | undefined {
	const tab = tabOf(layout, handle);
	if (tab?.handle === CONTENT && tab.sections.length === 1) return 'Content needs a section.';
	if (action === 'remove' && cardsIn(layout, handle).length > 0) {
		return 'Move or delete its fields first.';
	}
	return undefined;
}

export const isSystemTab = (handle: string) => handle === CONTENT || handle === SIDEBAR;
export function addTab(layout: Layout): { layout: Layout; handle: string } {
	const handle = `new:${layout.next}`;
	const section = `new:${layout.next + 1}`;
	const tab: RawTab = {
		handle,
		label: 'New tab',
		sections: [{ handle: section, label: 'Main' }],
	};
	const end = layout.tabs.findIndex((one) => one.handle === SIDEBAR);
	return {
		handle,
		layout: {
			...layout,
			next: layout.next + 2,
			fresh: [...layout.fresh, handle, section],
			tabs: layout.tabs.toSpliced(end < 0 ? layout.tabs.length : end, 0, tab),
		},
	};
}
export const renameTab = (layout: Layout, handle: string, label: string): Layout =>
	withTab(layout, handle, (tab) => ({ ...tab, label }));
/** Content is always the first and Sidebar the last. */
export const canMoveTab = ({ tabs }: Layout, handle: string, by: 1 | -1): boolean => {
	const next = tabs[tabs.findIndex((tab) => tab.handle === handle) + by];
	return !isSystemTab(handle) && next !== undefined && !isSystemTab(next.handle);
};
export const moveTab = (layout: Layout, handle: string, by: 1 | -1): Layout =>
	canMoveTab(layout, handle, by)
		? {
				...layout,
				tabs: swap(
					layout.tabs,
					layout.tabs.findIndex((tab) => tab.handle === handle),
					by,
				),
			}
		: layout;
export function tabProblem(layout: Layout, handle: string): string | undefined {
	if (isSystemTab(handle)) return 'This tab is always there.';
	const tab = layout.tabs.find((one) => one.handle === handle);
	return tab?.sections.some((section) => cardsIn(layout, section.handle).length > 0)
		? 'Move or delete its fields first.'
		: undefined;
}
export const removeTab = (layout: Layout, handle: string): Layout =>
	tabProblem(layout, handle)
		? layout
		: { ...layout, tabs: layout.tabs.filter((tab) => tab.handle !== handle) };

/** `CTA label depends on CTA link, which already depends on CTA label.` */
export function loopProblem(layout: Layout, system: readonly string[]) {
	const fields = layout.cards
		.filter(({ field }) => !system.includes(field.handle))
		.map(({ field }) => ({ ...field, required: field.required === true }));
	const loop = findLoop(fields, sectionsOf(layout));
	if (!loop) return undefined;
	const names = loop.map((handle) => {
		const field = layout.cards.find((card) => card.field.handle === handle)?.field;
		return field ? labelOf(field) : handle;
	});
	return {
		handles: loop,
		message:
			loop.length === 2
				? `${names[0]} depends on itself.`
				: `${names[0]} depends on ${names[1]}, which already depends on ${names[0]}.`,
	};
}

export const hasValue = ({ type }: RawField) => infoOf(type)?.hasValue ?? true;

/** Settings that mean the same for every type. */
const common = [
	'handle',
	'label',
	'instructions',
	'section',
	'width',
	'required',
	'localizable',
	'conditions',
	'visibility',
	'error',
];
/** The field with another type. Settings of the old type go. */
export function retyped(field: RawField, type: FieldType, sources: Sources): RawField {
	const kept = Object.fromEntries(Object.entries(field).filter(([name]) => common.includes(name)));
	const start = startOf(type, sources);
	const options = 'options' in start && field.options ? { options: field.options } : {};
	return { ...kept, type, ...start, ...options } as RawField;
}
export const replaceField = (layout: Layout, key: string, field: RawField): Layout =>
	withCards(
		layout,
		layout.cards.map((card) => (card.key === key ? { ...card, field, inside: undefined } : card)),
	);

/** Fields with another handle than in the file. `open`: groups that are open, from the outside. */
export function movesOf(levels: readonly { layout: Layout; open?: string | undefined }[]): Move[] {
	const collect = (layout: Layout, at: string, depth: number | undefined): Move[] =>
		layout.cards.flatMap((card) => {
			const { saved, field, leavesValues, key } = card;
			if (saved === undefined) return [];
			const from = at + saved;
			const own =
				field.handle === saved ? [] : [{ from, to: field.handle, migrate: !leavesValues }];
			// Nothing inside has values when the whole group starts anew.
			if (own.length > 0 && leavesValues) return own;
			const isOpen = depth !== undefined && levels[depth]!.open === key;
			const inside = isOpen ? levels[depth + 1]!.layout : card.inside;
			const nested = inside ? collect(inside, `${from}/`, isOpen ? depth + 1 : undefined) : [];
			return [...own, ...nested];
		});
	return levels[0] ? collect(levels[0].layout, '', 0) : [];
}
