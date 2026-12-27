import { readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { text as textOf } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
	CHILDREN,
	compositionProblem,
	elementsIn,
	isLocalPage,
	nodeAt,
	own,
	sorted,
	type Components,
	type CompositionNode,
} from '../../composition.ts';
import { classesOf } from '../../styles.ts';
import { isValues } from '../../structure.ts';
import { pathOf } from '../content/page-checks.ts';
import { AddressTakenError, InvalidFieldsError } from '../content/entry-errors.ts';
import type { EntryData, Project } from '../content/entry-files.ts';
import { hashOf } from '../storage/files.ts';
import { listStyles } from '../styles/shared-styles.ts';
import { CliError, type Answer, type Problem } from './cli-types.ts';
import { describeKit, showKit } from './page-kit.ts';
import { findTarget, inOneStep, seenOf, type PageTarget } from './page-target.ts';
import { fromShort, outlineOf, toShort } from './short-form.ts';
import { checkSite } from './site-check.ts';

export const pageUsage = `pnpm cms page <command>

  kit [word]                        What pages are made of: classes, components, variables, pictures
  outline <page> [id] [depth]       Elements of a page, a line for each. The depth is 3
  show <page> <id>...               Elements in the short form
  put <page> <file>                 Adds elements in the short form at the end
  put <page> <file> replace <id>    Also: before, after, into. With into: --slot <name>
  remove <page> <id>...             Removes elements
  new <page> <file>                 Creates a page from its fields and \`editor\`. --parent <key>

<page>: home, home.de, blog/first-post, templates/page, sections/cta. <file>: a path, or - for input.

put, remove and new write a draft, and a person publishes it.
  --live     Publish at once. Only when the person asked for it
  --draft    Go on with the draft that is there. Only when it is yours or the person agreed`;

const wrong = () => new CliError(pageUsage);
const print = (value: unknown) => stringify(value, { lineWidth: 0 });
/** To see whether somebody has changed an element since it was shown. */
const markOf = (node: CompositionNode) => hashOf(JSON.stringify(sorted(node))).slice(0, 12);
const showMark = (node: CompositionNode) => `# seen: ${node.id} ${markOf(node)}`;

const editorOf = ({ name, fields }: PageTarget) => {
	const field = fields.find(({ type }) => type === 'visual_editor');
	if (field?.type === 'visual_editor') return field;
	throw new CliError(`${name} has no field for the visual editor`);
};

/** The elements of a file. Broken ones are left for `validate` to explain. */
function nodesIn(target: PageTarget, data: EntryData): CompositionNode[] {
	const { handle } = editorOf(target);
	const value = data[handle];
	const hasOrigin = (target.origin?.live ?? target.origin?.draft)?.data[handle] !== undefined;
	if (isLocalPage(value) || (value === undefined && hasOrigin)) {
		throw new CliError(
			`${target.name} takes its elements from the original language. Its own texts stand in “${handle}: { by-element: … }” of the file, see docs/localization.md`,
		);
	}
	const problem = value !== undefined && compositionProblem(value);
	if (problem) throw new CliError(`${target.name}: ${handle} ${problem}`);
	return (value ?? []) as CompositionNode[];
}

async function open(project: Project, name: string) {
	const target = await findTarget(project, name);
	const versions = await target.load();
	if (!versions) throw new CliError(`There is no page ${target.name}`);
	const { components } = editorOf(target);
	return { target, versions, components, isDraft: versions.draft !== undefined };
}
function requireNode(nodes: readonly CompositionNode[], id: string): CompositionNode {
	const node = nodeAt(nodes, id);
	if (node) return node;
	throw new CliError(`The page has no element “${id}”. Look at it with page outline`);
}

const readInput = (root: string, file: string) =>
	(file === '-' ? textOf(process.stdin) : readFile(resolve(root, file), 'utf8')).catch(() => {
		throw new CliError(`There is no file ${file}`);
	});
function parseInput(text: string): unknown {
	try {
		return parse(text);
	} catch (error) {
		throw new CliError(`The file is not YAML: ${(error as Error).message}`);
	}
}

/** The list around an element, in the copy that is being changed. */
function placeOf(nodes: CompositionNode[], id: string) {
	const { parents } = elementsIn(nodes).find(({ node }) => node.id === id)!;
	const around = parents.at(-1);
	const lists = around ? Object.values(around.slots ?? {}) : [nodes];
	const list = lists.find((one) => one.some((node) => node.id === id))!;
	return { list, index: list.findIndex((node) => node.id === id) };
}

interface Options {
	live: boolean;
	draft: boolean;
}

/** `act` changes a copy of what is in the file at this moment, and returns the new elements. */
async function change(
	project: Project,
	name: string,
	options: Options,
	act: (nodes: CompositionNode[], components: Components) => CompositionNode[],
): Promise<Answer> {
	const target = await findTarget(project, name);
	const { handle, components } = editorOf(target);
	const added = await inOneStep(project, target, async () => {
		const versions = await target.load();
		if (!versions) throw new CliError(`There is no page ${target.name}. Make it with page new`);
		if (versions.draft && versions.state !== 'published' && !options.draft) {
			throw new CliError(
				`${target.name} has a draft that is not published, maybe of a person. Nothing is changed. Ask, or go on with it: --draft`,
			);
		}
		const { data } = (versions.draft ?? versions.live)!;
		const nodes = structuredClone(nodesIn(target, data));
		const added = act(nodes, components);
		await target.save({ [handle]: nodes.length > 0 ? nodes : null }, seenOf(versions));
		if (options.live) await target.publish();
		return added;
	});
	return report(project, target, added, options);
}

async function unknownClasses({ root }: Project, nodes: readonly CompositionNode[]) {
	const known = await listStyles(root, 'classes');
	return elementsIn(nodes).flatMap(({ node }) =>
		[...new Set(Object.values(classesOf(node.classes)).flat())]
			.filter((name) => !known.has(name))
			.map((name) => ({ path: node.id, message: `There is no class “${name}”` })),
	);
}

async function report(
	project: Project,
	target: PageTarget,
	added: readonly CompositionNode[],
	{ live }: Options,
): Promise<Answer> {
	const file = relative(project.root, target.path(live ? 'live' : 'draft'));
	const problems: Problem[] = [
		...(await checkSite(project)).filter((problem) => problem.file === file),
		...(await unknownClasses(project, added)).map((one) => ({
			severity: 'warning' as const,
			file,
			...one,
		})),
	];
	return {
		data: {
			file,
			live,
			elements: added.map((node) => ({ id: node.id, seen: markOf(node) })),
			problems,
		},
		text: [
			`Saved ${file}${live ? ', it is live' : ', a draft'}`,
			...added.map(showMark),
			...problems.map(({ path, message }) => `! ${path ? `${path}: ` : ''}${message}`),
		].join('\n'),
	};
}

/** Refuses to write over an element that has changed since `show`, if the text says what was shown. */
function requireSeen(text: string, node: CompositionNode) {
	for (const [, id, mark] of text.matchAll(/^# seen: ([\w-]+) (\w+)$/gm)) {
		if (id === node.id && mark !== markOf(node)) {
			throw new CliError(`“${id}” has changed since you saw it. Show it again`);
		}
	}
}

const HOWS = ['replace', 'before', 'after', 'into'];

async function run(project: Project, args: string[]): Promise<Answer> {
	const { values, positionals } = parseArgs({
		args,
		allowPositionals: true,
		options: {
			live: { type: 'boolean', default: false },
			draft: { type: 'boolean', default: false },
			slot: { type: 'string', default: CHILDREN },
			parent: { type: 'string' },
		},
	});
	const [command, name, ...rest] = positionals;
	if (command === 'kit' && rest.length === 0) {
		const kit = await describeKit(project, name);
		return { data: kit, text: showKit(kit) };
	}
	if (!name) throw wrong();

	if (command === 'outline' && rest.length <= 2) {
		const { target, versions, components, isDraft } = await open(project, name);
		const nodes = nodesIn(target, (versions.draft ?? versions.live)!.data);
		const id = rest.find((one) => nodeAt(nodes, one) || !/^\d+$/.test(one));
		const depth = Number(rest.find((one) => one !== id) ?? 3);
		if (!(depth > 0)) throw wrong();
		const shown = id === undefined ? nodes : [requireNode(nodes, id)];
		const lines = outlineOf(components, shown, depth);
		return {
			data: { page: target.name, isDraft, elements: lines },
			text: [`${target.name}${isDraft ? ', the draft' : ''}`, ...lines].join('\n'),
		};
	}
	if (command === 'show' && rest.length > 0) {
		const { target, versions, components } = await open(project, name);
		const nodes = nodesIn(target, (versions.draft ?? versions.live)!.data);
		const found = rest.map((id) => requireNode(nodes, id));
		const elements = found.map((node) => toShort(components, node));
		return {
			data: elements,
			text: `${found.map(showMark).join('\n')}\n${print(elements).trimEnd()}`,
		};
	}
	if (command === 'put' && rest[0] && rest.length <= 3) {
		const [file, how, id = ''] = rest;
		if (how !== undefined && (!HOWS.includes(how) || !id)) throw wrong();
		const text = await readInput(project.root, file);
		const input = parseInput(text);
		return change(project, name, values, (nodes, components) => {
			const taken = new Set(elementsIn(nodes).map(({ node }) => node.id));
			const node = how ? requireNode(nodes, id) : undefined;
			if (how === 'replace') {
				requireSeen(text, node!);
				for (const { node: old } of elementsIn([node!])) taken.delete(old.id);
			}
			const parent = how === 'into' ? id : undefined;
			const list = Array.isArray(input) ? input : [input];
			const added = list.map((one) => fromShort(components, one, taken, parent));
			if (added.length === 0) throw new CliError('The file has no elements');
			if (!node) nodes.push(...added);
			else if (how === 'into') {
				const slots = (node.slots ??= {});
				slots[values.slot] = [...(own(slots, values.slot) ?? []), ...added];
			} else {
				const place = placeOf(nodes, id);
				const at = place.index + (how === 'after' ? 1 : 0);
				place.list.splice(at, how === 'replace' ? 1 : 0, ...added);
			}
			return added;
		});
	}
	if (command === 'remove' && rest.length > 0) {
		return change(project, name, values, (nodes) => {
			for (const id of rest) {
				requireNode(nodes, id);
				const { list, index } = placeOf(nodes, id);
				list.splice(index, 1);
			}
			return [];
		});
	}
	if (command === 'new' && rest[0] && rest.length === 1) {
		const input = parseInput(await readInput(project.root, rest[0]));
		if (!isValues(input) || typeof input.title !== 'string') {
			throw new CliError('A new page is title, other fields and editor with its elements');
		}
		const target = await findTarget(project, name);
		if (!target.create) throw new CliError('Templates and sections are created in the admin');
		const { handle, components } = editorOf(target);
		const taken = new Set<string>();
		const list = input[handle];
		const added = Array.isArray(list) ? list.map((one) => fromShort(components, one, taken)) : [];
		const key = name.split('/').at(-1)!.split('.')[0]!;
		const fields = { slug: key, ...input, ...(added.length > 0 && { [handle]: added }) };
		await inOneStep(project, target, async () => {
			if (await target.load()) throw new CliError(`${target.name} is there already`);
			await target.create!(fields, values.parent);
			if (values.live) await target.publish();
		});
		return report(project, target, added, values);
	}
	throw wrong();
}

/** `args`: everything after `pnpm cms page`. */
export async function answerPage(project: Project, args: string[]): Promise<Answer> {
	try {
		return await run(project, args);
	} catch (error) {
		if (error instanceof InvalidFieldsError) {
			const lines = error.errors.map((one) => `${pathOf(one)}: ${one.message}`);
			throw new CliError(`Nothing is saved:\n  ${lines.join('\n  ')}`);
		}
		const code = (error as { code?: string }).code;
		const isKnown = error instanceof AddressTakenError || code?.startsWith('ERR_PARSE_ARGS');
		if (isKnown) throw new CliError((error as Error).message);
		throw error;
	}
}
