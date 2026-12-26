import { join } from 'node:path';
import {
	elementsIn,
	isComposition,
	own,
	type CompositionNode,
	PAGE_BODY,
	PAGE_BODY_ID,
} from '../../composition.ts';
import { fontValueSchema, themeSchema } from '../../theme-config.ts';
import type { SnagaConfig } from '../../index.ts';
import { isEmpty } from '../../is-empty.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import { labelOfProperty, type StyleProperty } from '../../style-properties.ts';
import {
	BARE_MARK,
	classesOf,
	entriesOf,
	ROOT,
	stylesOf,
	type ElementStyles,
	type PartStyles,
	type StyleEntry,
} from '../../styles.ts';
import {
	groupOf,
	isStyleHandle,
	nameOfVariable,
	samplesOf,
	variableGroups,
	valueOfFont,
	variableIn,
	type Policies,
	type Variable,
	type VariableGroup,
} from '../../theme.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { componentsOf } from '../visual/components.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { loadVersions, type EntryData } from '../content/entry-files.ts';
import type { Versions } from '../content/entry-types.ts';
import { listFiles, readOrSkip, readPublic, readYaml, readYamlCached } from '../storage/files.ts';
import { oncePerVisit } from '../one-visit.ts';
import { styledIn } from '../visual/preview-request.ts';
import { isCssValue, styleErrors, sheetOf } from './styles.ts';

/**
 * What many elements share. Each definition is a file in `styles/<kind>/` with its draft next to it:
 * a class, the base of a component, a variable. A variable of the developer has a file only when
 * people gave it another value.
 */
const styleKinds = ['classes', 'components', 'variables'] as const;
export type StyleKind = (typeof styleKinds)[number];
export const isStyleKind = (name: string): name is StyleKind =>
	(styleKinds as readonly string[]).includes(name);

/** Of the leases: one person edits a definition, named `<kind>/<handle>`. */
export const STYLES = { area: 'styles' };

/** Expects a checked handle. */
export const stylePath = (
	root: string,
	kind: StyleKind,
	handle: string,
	version: 'live' | 'draft',
) => join(root, 'styles', kind, `${handle}${version === 'draft' ? '.draft' : ''}.yaml`);

/** Undefined when there is no file, or the name is not one. */
export const loadStyle = async (
	root: string,
	kind: StyleKind,
	handle: string,
	read: typeof readYaml = readYaml,
): Promise<Versions | undefined> =>
	isStyleHandle(handle)
		? loadVersions((version) => stylePath(root, kind, handle, version), read)
		: undefined;

export async function listStyles(
	root: string,
	kind: StyleKind,
	read: typeof readYaml = readYamlCached,
): Promise<Map<string, Versions>> {
	const names = (await listFiles(join(root, 'styles', kind))).map(
		(name) => /^([^.]+)(?:\.draft)?\.yaml$/.exec(name)?.[1],
	);
	const found = new Map<string, Versions>();
	for (const handle of new Set(names)) {
		const versions = handle && (await loadStyle(root, kind, handle, read));
		if (versions) found.set(handle, versions);
	}
	return found;
}

// ——— The theme of the developer ———

interface DeveloperTheme {
	variables: ReadonlyMap<string, Variable>;
	policies: Policies;
}
const fitsGroup = (group: VariableGroup, value: string) =>
	samplesOf[group].some((property) => isCssValue(property, value));

export function readTheme(config: SnagaConfig['theme']): DeveloperTheme {
	const { variables, policies } = themeSchema.parse(config ?? {});
	const read = Object.entries(variables).map(([handle, { label, ...variable }]) => {
		for (const value of [variable.value, variable.dark]) {
			if (value === undefined || fitsGroup(variable.group, value)) continue;
			throw new Error(`Variable “${handle}”: “${value}” is not a value for ${variable.group}`);
		}
		return [handle, { title: label ?? labelFrom(handle), ...variable }] as const;
	});
	const all = variableGroups.map(({ handle }) => [handle, policies[handle] ?? 'preferred']);
	return { variables: new Map(read), policies: Object.fromEntries(all) as Policies };
}
const registry = new Map<string, DeveloperTheme>();
const none = readTheme(undefined);
/** Stops a server whose theme is described wrong. */
export function openTheme(root: string, { theme }: Pick<SnagaConfig, 'theme'>) {
	registry.set(root, readTheme(theme));
}
export const themeOf = (root: string): DeveloperTheme => registry.get(root) ?? none;

// ——— What a definition says ———

/** The class is for one part of an element, whichever it is put on. */
export const classStyles = (data: EntryData | undefined): PartStyles =>
	stylesOf({ [ROOT]: data?.styles })[ROOT] ?? {};
export const baseStyles = (data: EntryData | undefined): ElementStyles => stylesOf(data?.styles);

/** Without a value a variable of the developer is as in the code. */
export const hasValue = (data: EntryData | undefined) =>
	data?.value !== undefined || data?.font !== undefined;
/** Undefined for a font that is written wrong too: the file may be edited by hand. */
export const fontOf = (data: EntryData | undefined) =>
	data?.font === undefined ? undefined : fontValueSchema.safeParse(data.font).data;

/** The value of people, or of the developer where people gave none. */
export function variableFrom(
	developer: Variable | undefined,
	data: EntryData | undefined,
	handle: string,
): Variable | undefined {
	const text = (value: unknown) =>
		typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
	const value = text(data?.value);
	const group =
		developer?.group ?? variableGroups.find((one) => one.handle === data?.group)?.handle;
	const title = developer?.title ?? data?.title ?? labelFrom(handle);
	if (!group) return undefined;
	const font = fontOf(data);
	if (font) return { title, group, value: valueOfFont(handle, font), font };
	if (value === undefined) return developer;
	return { title, group, value, dark: text(data?.dark) };
}

/** Why the values are not for this group. */
export function variableErrors({ group, value, dark, font }: Variable): FieldError[] {
	if (font) {
		if (group !== 'typography') return [{ handle: 'font', message: 'Only typography has fonts' }];
		return font.files.length === 0 ? [{ handle: 'font', message: 'Choose at least one file' }] : [];
	}
	const { noun } = variableGroups.find(({ handle }) => handle === group)!;
	return Object.entries({ value, dark }).flatMap(([handle, one]) =>
		one === undefined || fitsGroup(group, one)
			? []
			: [{ handle, message: `“${one.slice(0, 100)}” is not a value for ${noun}` }],
	);
}
export const variableFits = ({ value, dark }: Variable, property: StyleProperty) =>
	isCssValue(property, value) && (dark === undefined || isCssValue(property, dark));

// ——— What a page is drawn with ———

export interface SharedStyles {
	classes: ReadonlyMap<string, { title: string; styles: PartStyles }>;
	bases: ReadonlyMap<string, ElementStyles>;
	variables: ReadonlyMap<string, Variable>;
}
export const titleOfStyle = (handle: string, data: EntryData | undefined) =>
	data?.title ?? labelFrom(handle);

/** `live`: as visitors have it. `draft`: with everything that waits for publication. */
export async function readShared(
	root: string,
	version: 'live' | 'draft',
	read: typeof readYaml = readYamlCached,
	/** What a person tries out now: a definition by the name `<kind>/<handle>`. */
	trials: ReadonlyMap<string, EntryData> = new Map(),
): Promise<SharedStyles> {
	const dataOf = async (kind: StyleKind) => {
		const found = new Map<string, EntryData>();
		for (const [handle, { live, draft }] of await listStyles(root, kind, read)) {
			const file = version === 'draft' ? (draft ?? live) : live;
			if (file) found.set(handle, file.data);
		}
		for (const [name, data] of trials) {
			const [area, handle] = name.split('/');
			if (area === kind) found.set(handle!, data);
		}
		return found;
	};
	const [classes, bases, own] = [
		await dataOf('classes'),
		await dataOf('components'),
		await dataOf('variables'),
	];
	const developer = themeOf(root).variables;
	const variables = [...new Set([...developer.keys(), ...own.keys()])].flatMap((handle) => {
		const variable = variableFrom(developer.get(handle), own.get(handle), handle);
		return variable && variableErrors(variable).length === 0 ? [[handle, variable] as const] : [];
	});
	return {
		classes: new Map(
			[...classes].map(([handle, data]) => [
				handle,
				{ title: titleOfStyle(handle, data), styles: classStyles(data) },
			]),
		),
		bases: new Map([...bases].map(([handle, data]) => [handle, baseStyles(data)])),
		variables: new Map(variables),
	};
}
/** Several files that go live as one change, by the root of the site. */
const swaps = new Map<string, { count: number; running: Promise<unknown> | undefined }>();
/** Pages are drawn with all files as they were before `change` or as they are after it. */
export async function swapStyles<T>(root: string, change: () => Promise<T>): Promise<T> {
	const swap = swaps.get(root) ?? { count: 0, running: undefined };
	swaps.set(root, swap);
	swap.count++;
	const result = change();
	swap.running = result.catch(() => undefined);
	try {
		return await result;
	} finally {
		swap.running = undefined;
	}
}
/**
 * For the page that is asked for now: a preview can show more than what is live. The theme and the
 * elements ask for it apart, and both get the same.
 */
export const shownStyles = (root: string): Promise<SharedStyles> =>
	oncePerVisit(`styles ${root}`, () => readShown(root));
async function readShown(root: string): Promise<SharedStyles> {
	const trials = styledIn();
	for (;;) {
		while (swaps.get(root)?.running) await swaps.get(root)!.running;
		const count = swaps.get(root)?.count;
		const shared = await (trials
			? readShared(root, 'draft', readOrSkip, trials)
			: readShared(root, 'live', readPublic));
		// Otherwise a part of the files may be from before the change.
		if (swaps.get(root)?.count === count) return shared;
	}
}

/** Styles of an element from the weakest: the base of its component, its classes, its own. */
export function layersOf(
	{ classes, bases }: Pick<SharedStyles, 'classes' | 'bases'>,
	node: Pick<CompositionNode, 'component' | 'classes' | 'styles'>,
	parts: Readonly<Record<string, string>>,
): ElementStyles[] {
	const named = classesOf(node.classes);
	const shared = Object.keys(parts).flatMap((part) =>
		(own(named, part) ?? []).flatMap((handle) => {
			const found = classes.get(handle);
			return found ? [{ [part]: found.styles }] : [];
		}),
	);
	return [bases.get(node.component) ?? {}, ...shared, stylesOf(node.styles)];
}

const bodySelector = (isEdited: boolean) => (isEdited ? `body:not([${BARE_MARK}])` : 'body');
/**
 * The look of the page around its elements, from the weakest: that of a template, then that of the
 * entry in it. What all pages have is weaker and stands in the CSS of the theme.
 */
export const pageCss = (
	shared: Pick<SharedStyles, 'classes'>,
	pages: readonly CompositionNode[],
	addressOf: (asset: string) => string | undefined,
	useVariable: (handle: string, property: StyleProperty) => boolean,
	isEdited: boolean,
): string | undefined => {
	const parts = { [ROOT]: '' };
	const layers = pages.flatMap((page) => layersOf({ ...shared, bases: new Map() }, page, parts));
	const place = { selector: bodySelector(isEdited), below: 1 };
	return sheetOf(PAGE_BODY_ID, layers, parts, addressOf, useVariable, isEdited, place)?.css;
};
/** Variables of the theme and the look that all pages have. */
export function themeCss({ variables, bases }: SharedStyles, isEdited: boolean): string {
	const body = sheetOf(
		PAGE_BODY_ID,
		[bases.get(PAGE_BODY) ?? {}],
		{ [ROOT]: '' },
		() => undefined,
		(handle, property) => {
			const variable = variables.get(handle);
			return variable !== undefined && variableFits(variable, property);
		},
		isEdited,
		{ selector: bodySelector(isEdited) },
	);
	return [variablesCss(variables), body?.css].filter(Boolean).join('\n');
}

/** Custom properties for `:root`. The dark ones follow the system of the visitor. */
export function variablesCss(variables: Iterable<readonly [string, Variable]>): string {
	const all = [...variables].sort(([a], [b]) => (a < b ? -1 : 1));
	const lines = (pick: (one: Variable) => string | undefined) =>
		all
			.flatMap(([handle, one]) => {
				const value = pick(one);
				return value === undefined ? [] : [`${nameOfVariable(handle)}: ${value}`];
			})
			.join('; ');
	const [light, dark] = [lines(({ value }) => value), lines(({ dark }) => dark)];
	return [
		light && `:root { ${light} }`,
		dark && `@media (prefers-color-scheme: dark) { :root { ${dark} } }`,
	]
		.filter(Boolean)
		.join('\n');
}

// ——— What must not be written or published ———

/** Values that the policy of their group does not allow, except those in `known`. */
export function policyErrors(
	policies: Policies,
	known: readonly StyleEntry[],
	next: readonly StyleEntry[],
): string[] {
	const pair = ({ property, value }: StyleEntry) => `${property}:${JSON.stringify(value)}`;
	const old = new Set(known.map(pair));
	const refused = next.flatMap((entry) => {
		const group = groupOf(entry.property);
		const isFine =
			!group || policies[group] !== 'strict' || variableIn(entry.value) || old.has(pair(entry));
		return isFine
			? []
			: [`${labelOfProperty(entry.property)} takes only a variable of the theme on this site`];
	});
	return [...new Set(refused)];
}
/** `raw`: the value of a field with elements. */
export const stylesIn = (raw: unknown): StyleEntry[] =>
	isComposition(raw) ? elementsIn(raw).flatMap(({ node }) => entriesOf(node.styles)) : [];

/** Stops a save that brings a value past the policy. What was there before can stay. */
export function requirePolicies(
	root: string,
	fields: readonly Pick<Field, 'type' | 'handle'>[],
	known: readonly (Record<string, unknown> | undefined)[],
	next: Record<string, unknown>,
) {
	const errors = fields.flatMap(({ type, handle }) =>
		type === 'visual_editor'
			? policyErrors(
					themeOf(root).policies,
					known.flatMap((data) => stylesIn(data?.[handle])),
					stylesIn(next[handle]),
				).map((message) => ({ handle, message }))
			: [],
	);
	if (errors.length > 0) throw new InvalidFieldsError(errors);
}

/** Variables that are not live, or that do not suit their property. */
export function variableProblems(
	variables: SharedStyles['variables'],
	entries: readonly StyleEntry[],
	/** Names of variables that have only a draft. */
	drafts: ReadonlyMap<string, string>,
): string[] {
	return entries.flatMap(({ property, value }) => {
		const handle = variableIn(value);
		if (handle === undefined) return [];
		const variable = variables.get(handle);
		if (!variable) {
			const draft = drafts.get(handle);
			return draft === undefined
				? [`The variable “${handle}” is gone`]
				: [`The variable “${draft}” is not published yet`];
		}
		return variableFits(variable, property)
			? []
			: [`${labelOfProperty(property)} cannot have the variable “${variable.title}”`];
	});
}
const draftsOf = async (root: string, kind: StyleKind) =>
	new Map(
		[...(await listStyles(root, kind, readYaml))].flatMap(([handle, { live, draft }]) =>
			live || !draft ? [] : [[handle, titleOfStyle(handle, draft.data)] as const],
		),
	);

/** Shared styles that are not live, so elements that need them cannot go live either. */
export async function sharedStyleErrors(
	root: string,
	field: string,
	nodes: readonly CompositionNode[],
): Promise<FieldError[]> {
	const all = elementsIn(nodes).map(({ node }) => node);
	const isPlain = ({ classes, styles }: CompositionNode) => isEmpty(classes) && isEmpty(styles);
	if (all.every(isPlain)) return [];
	const live = await readShared(root, 'live', readYaml);
	const drafts = await draftsOf(root, 'classes');
	const newVariables = await draftsOf(root, 'variables');
	return all.flatMap((node) => {
		const classes = [...new Set(Object.values(classesOf(node.classes)).flat())];
		const missing = classes.flatMap((handle) => {
			if (live.classes.has(handle)) return [];
			const title = drafts.get(handle);
			return title === undefined
				? [`The class “${handle}” is gone`]
				: [`The class “${title}” is not published yet`];
		});
		const problems = variableProblems(live.variables, entriesOf(node.styles), newVariables);
		return [...missing, ...new Set(problems)].map((message) => ({
			handle: `${field}.${node.id}`,
			message,
		}));
	});
}

/** Mistakes in a class or in a base, whether or not it is ready to go live. */
export function definitionErrors(root: string, kind: StyleKind, handle: string, data: EntryData) {
	const errors: FieldError[] = [];
	const isNamed =
		kind === 'classes' || (kind === 'variables' && !themeOf(root).variables.has(handle));
	if (isNamed && !data.title?.trim()) {
		errors.push({ handle: 'title', message: 'Give it a name' });
	}
	const raw = kind === 'classes' ? { [ROOT]: data.styles } : data.styles;
	const entries = kind === 'variables' ? [] : entriesOf(raw);
	if (entries.some(({ value }) => typeof value !== 'string')) {
		errors.push({
			handle: 'styles',
			message: 'A picture of the library stays with its element and cannot be shared',
		});
	}
	errors.push(...styleErrors(raw).map((message) => ({ handle: 'styles', message })));
	if (kind === 'components') {
		const parts = own(componentsOf(root), handle)?.styles ?? {};
		const gone = entries.find(({ part }) => !Object.hasOwn(parts, part));
		if (gone) errors.push({ handle: 'styles', message: `It has no part “${gone.part}”` });
	}
	return errors;
}
/** Entries of the styles in a class or in a base. */
export const definedIn = (kind: StyleKind, data: EntryData | undefined): StyleEntry[] =>
	kind === 'variables'
		? []
		: entriesOf(kind === 'classes' ? { [ROOT]: data?.styles } : data?.styles);
