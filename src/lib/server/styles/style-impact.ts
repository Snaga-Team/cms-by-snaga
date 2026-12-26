import { isDeepStrictEqual } from 'node:util';
import { elementsIn, sectionsIn, sorted, type CompositionNode } from '../../composition.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import { classesOf, entriesOf, ROOT, showPlace, type StyleEntry } from '../../styles.ts';
import { labelOfProperty, type StyleProperty } from '../../style-properties.ts';
import { variableIn, type Variable, type VariableGroup } from '../../theme.ts';
import type { Access } from '../access/access.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import type { EntryData, Project } from '../content/entry-files.ts';
import { listSets } from '../globals/globals.ts';
import {
	findNodeUses,
	seesUse,
	showPage,
	type SectionHolder,
} from '../templates/section-impact.ts';
import type { SectionPage } from '../templates/section-impact-types.ts';
import { findFontFiles, fontErrors, fontErrorsIn, showFont, type FontNames } from './site-fonts.ts';
import {
	definedIn,
	definitionErrors,
	fontOf,
	hasValue,
	listStyles,
	loadStyle,
	readShared,
	STYLES,
	themeOf,
	titleOfStyle,
	variableErrors,
	variableFits,
	variableFrom,
	variableProblems,
	type StyleKind,
} from './shared-styles.ts';
import { editorOf } from '../templates/leases.ts';
import { hashOf } from '../templates/template-impact.ts';
import {
	listVariants,
	liveVariant,
	nodesOf,
	SECTIONS_KIND,
	titleOfVariant,
} from '../templates/templates.ts';
import { readYaml } from '../storage/files.ts';

/** Who has a class, a base or a variable. */
export interface StyleUsage {
	/** Different elements: one of a template counts once, on however many pages it is. */
	elements: number;
	/** Those that the person may see, on the site and in drafts. */
	pages: SectionPage[];
	templates: SectionHolder[];
	sections: SectionHolder[];
	/** Only for a variable: titles of the classes and components that have it. */
	styles: string[];
	/** Pages that the person does not see. */
	hidden: number;
}
interface Found extends StyleUsage {
	/** Properties that have each of the variables. */
	properties: Map<string, Set<StyleProperty>>;
	/** Everything, for telling whether it changed. */
	all: unknown;
}

/** Everything that the definitions reach together, in what the site shows and in drafts. */
async function findStyleUses(
	project: Project,
	access: Access,
	kind: StyleKind,
	handles: readonly string[],
): Promise<Found> {
	const { root } = project;
	const properties = new Map(handles.map((handle) => [handle, new Set<StyleProperty>()]));
	/** Whether one of them has a variable that is asked about. */
	const note = (entries: readonly StyleEntry[]) => {
		const found = entries.flatMap(({ property, value }) => {
			const of = properties.get(variableIn(value) ?? '');
			return of ? [of.add(property)] : [];
		});
		return found.length > 0;
	};
	/** Classes and components that bring the variable to their elements. */
	const through = { classes: new Set<string>(), components: new Set<string>() };
	const styles: string[] = [];
	if (kind !== 'variables') for (const handle of handles) through[kind].add(handle);
	else {
		for (const area of ['classes', 'components'] as const) {
			for (const [name, { live, draft }] of await listStyles(root, area, readYaml)) {
				if (!note([live, draft].flatMap((file) => definedIn(area, file?.data)))) continue;
				through[area].add(name);
				styles.push(
					area === 'classes' ? titleOfStyle(name, (draft ?? live)?.data) : labelFrom(name),
				);
			}
		}
	}
	const uses = (node: CompositionNode) => {
		return (
			(kind === 'variables' && note(entriesOf(node.styles))) ||
			through.components.has(node.component) ||
			Object.values(classesOf(node.classes))
				.flat()
				.some((name) => through.classes.has(name))
		);
	};
	const idsIn = (nodes: readonly CompositionNode[]) =>
		elementsIn(nodes).flatMap(({ node }) => (uses(node) ? [node.id] : []));

	const sections: (SectionHolder & { ids: string[] })[] = [];
	const live = new Map<string, Map<string, string[]>>();
	for (const { handle: section, title } of await listSets(root, SECTIONS_KIND)) {
		const variants = await listVariants(root, SECTIONS_KIND, section);
		const shown = new Map<string, string[]>();
		for (const [name, versions] of variants) {
			for (const state of ['live', 'draft'] as const) {
				const file = versions[state];
				const ids = file ? idsIn(nodesOf(file.data)) : [];
				if (state === 'live' && file) shown.set(name, ids);
				if (ids.length === 0) continue;
				const variant = { handle: name, title: titleOfVariant(name, versions) };
				sections.push({ handle: section, title, variant, state, ids });
			}
		}
		live.set(section, shown);
	}
	const { pages, templates } = await findNodeUses(project, (nodes) => [
		...idsIn(nodes),
		...sectionsIn(nodes).flatMap(({ section, variant }) => {
			const shown = live.get(section);
			const name = shown && liveVariant(new Set(shown.keys()), variant);
			return (name !== undefined && shown!.get(name)) || [];
		}),
	]);
	const visible = pages.filter(seesUse(access));
	const ids = [
		...[...pages, ...templates].flatMap(({ wanted }) => wanted),
		...sections.flatMap((one) => one.ids),
	];
	return {
		elements: new Set(ids).size,
		pages: visible.map(showPage),
		templates: templates.map(({ wanted: _, ...holder }) => holder),
		sections: sections.map(({ ids: _, ...holder }) => holder),
		styles,
		hidden: pages.length - visible.length,
		properties,
		all: [pages, templates, sections, styles],
	};
}

export async function findStyleUsage(
	project: Project,
	access: Access,
	kind: StyleKind,
	handle: string,
): Promise<{ usage: StyleUsage; isUsed: boolean }> {
	const { properties: _, all: __, ...usage } = await findStyleUses(project, access, kind, [handle]);
	return { usage, isUsed: usage.elements + usage.styles.length > 0 };
}

/** One line of the comparison. Undefined: there is no value on this side. */
interface StyleChangeRow {
	label: string;
	before: string | undefined;
	after: string | undefined;
}
/** What publishing a definition changes. */
export interface StyleReview {
	title: string;
	usage: StyleUsage;
	changes: StyleChangeRow[];
	isNew: boolean;
	errors: FieldError[];
	seen: string;
}

function changesOf(
	kind: StyleKind,
	before: EntryData | undefined,
	after: EntryData,
	titleOf: (variable: string) => string,
	files: FontNames,
): StyleChangeRow[] {
	const show = (value: unknown) => {
		const variable = variableIn(value);
		return variable === undefined ? String(value) : titleOf(variable);
	};
	const read = (data: EntryData | undefined): Map<string, string> =>
		new Map(
			kind === 'variables'
				? [
						...(fontOf(data)
							? [
									['Font', showFont(fontOf(data)!, files)],
									['Fallback', fontOf(data)!.fallback],
								]
							: [
									['Light', data?.value],
									['Dark', data?.dark],
								]),
					].flatMap(([label, value]) =>
						value === undefined ? [] : [[String(label), String(value)] as const],
					)
				: definedIn(kind, data).map((entry) => {
						const part = entry.part === ROOT ? undefined : labelFrom(entry.part);
						const place = [part, ...showPlace(entry)].filter(Boolean).join(' · ');
						const label = labelOfProperty(entry.property);
						return [place ? `${label} (${place})` : label, show(entry.value)];
					}),
		);
	const [old, next] = [read(before), read(after)];
	const rows = [...new Set([...old.keys(), ...next.keys()])].map((label) => ({
		label,
		before: old.get(label),
		after: next.get(label),
	}));
	if (before?.title !== after.title && kind !== 'components' && before) {
		rows.unshift({ label: 'Name', before: before.title, after: after.title });
	}
	return rows.filter((row) => row.before !== row.after);
}

/** Why the variable cannot go live with this value. */
function valueErrors(
	developer: Variable | undefined,
	data: EntryData,
	handle: string,
	properties: ReadonlySet<StyleProperty>,
): FieldError[] {
	const next = variableFrom(developer, data, handle);
	if (!next) return [{ handle: 'value', message: 'Give it a value' }];
	const wrong = variableErrors(next);
	if (wrong.length > 0) return wrong;
	return [...properties]
		.filter((property) => !variableFits(next, property))
		.map((property) => ({
			handle: next.font ? 'font' : 'value',
			message: `Something has it as ${labelOfProperty(property)}, where this value does not work`,
		}));
}
/** For a variable of the developer the way back is a value too. */
const wholeValue = (developer: Variable | undefined, data: EntryData | undefined) =>
	developer && !hasValue(data) ? { ...data, value: developer.value, dark: developer.dark } : data;
const hiddenErrors = ({ hidden }: Pick<StyleUsage, 'hidden'>): FieldError[] =>
	hidden > 0
		? [
				{
					handle: '',
					message:
						'Some pages with this style are closed to your role. Someone who can see all of them has to publish it',
				},
			]
		: [];

/**
 * `data`: what the person has not saved yet. Without it, the draft. The person has to see every page
 * that the change reaches, as with shared sections.
 */
export async function reviewStyle(
	project: Project,
	access: Access,
	kind: StyleKind,
	handle: string,
	data?: EntryData,
): Promise<StyleReview | undefined> {
	const { root } = project;
	const versions = await loadStyle(root, kind, handle);
	const after = data ?? (versions?.draft ?? versions?.live)?.data;
	if (!after) return undefined;
	const { properties, all, ...usage } = await findStyleUses(project, access, kind, [handle]);
	const developer = themeOf(root).variables.get(handle);
	const shared = await readShared(root, 'live', readYaml);

	const errors = definitionErrors(root, kind, handle, after);
	if (kind === 'variables') {
		errors.push(...valueErrors(developer, after, handle, properties.get(handle)!));
		errors.push(...(await fontErrors(root, after)));
	} else {
		const drafts = new Map(
			[...(await listStyles(root, 'variables', readYaml))].flatMap(([name, { live, draft }]) =>
				live || !draft ? [] : [[name, titleOfStyle(name, draft.data)] as const],
			),
		);
		const problems = variableProblems(shared.variables, definedIn(kind, after), drafts);
		errors.push(...[...new Set(problems)].map((message) => ({ handle: 'styles', message })));
	}
	errors.push(...hiddenErrors(usage));
	const before = versions?.live?.data;
	const whole = (data: EntryData | undefined) =>
		kind === 'variables' ? wholeValue(developer, data) : data;
	return {
		title:
			kind === 'components' ? labelFrom(handle) : (developer?.title ?? titleOfStyle(handle, after)),
		usage,
		changes: isDeepStrictEqual(before, after)
			? []
			: changesOf(
					kind,
					whole(before),
					whole(after)!,
					(name) => shared.variables.get(name)?.title ?? name,
					await findFontFiles(root, [before, after]),
				),
		isNew: !versions?.live,
		errors,
		// Without the version of the draft: what is saved and what was looked at have the same data.
		seen: hashOf([versions?.live?.version, sorted(after), all]),
	};
}

/** `GET styles/drafts`: what publishing all drafts of variables changes. */
export interface VariablesReview {
	variables: {
		handle: string;
		title: string;
		group: VariableGroup | undefined;
		changes: StyleChangeRow[];
		errors: FieldError[];
	}[];
	/** Someone else edits them now, so they stay drafts. */
	held: { handle: string; title: string; editor: string }[];
	/** Of all of them together. */
	usage: StyleUsage;
	/** What stops all of them. */
	errors: FieldError[];
	seen: string;
}

export async function reviewVariables(
	project: Project,
	access: Access,
	userId: string,
	nameOf: (userId: string) => string,
): Promise<VariablesReview> {
	const { root } = project;
	const developers = themeOf(root).variables;
	const drafts = [...(await listStyles(root, 'variables', readYaml))].flatMap(
		([handle, { live, draft }]) => {
			if (!draft) return [];
			const title = developers.get(handle)?.title ?? titleOfStyle(handle, draft.data);
			const editor = editorOf(root, STYLES, `variables/${handle}`);
			return [{ handle, title, live, draft, editor: editor === userId ? undefined : editor }];
		},
	);
	const mine = drafts.filter(({ editor }) => editor === undefined);
	const { properties, all, ...usage } = await findStyleUses(
		project,
		access,
		'variables',
		mine.map(({ handle }) => handle),
	);
	const files = await findFontFiles(
		root,
		mine.flatMap(({ live, draft }) => [live?.data, draft.data]),
	);
	const variables = mine.map(({ handle, title, live, draft }) => {
		const developer = developers.get(handle);
		const [before, after] = [wholeValue(developer, live?.data), wholeValue(developer, draft.data)!];
		return {
			handle,
			title,
			group: variableFrom(developer, draft.data, handle)?.group,
			changes: changesOf('variables', before, after, (name) => name, files),
			errors: [
				...definitionErrors(root, 'variables', handle, draft.data),
				...valueErrors(developer, draft.data, handle, properties.get(handle)!),
				...fontErrorsIn(draft.data, files),
			],
		};
	});
	return {
		variables,
		held: drafts.flatMap(({ handle, title, editor }) =>
			editor === undefined ? [] : [{ handle, title, editor: nameOf(editor) }],
		),
		usage,
		errors: hiddenErrors(usage),
		seen: hashOf([
			drafts.map(({ handle, live, draft, editor }) => [
				handle,
				editor ?? [live?.version, draft.version],
			]),
			variables,
			all,
		]),
	};
}
