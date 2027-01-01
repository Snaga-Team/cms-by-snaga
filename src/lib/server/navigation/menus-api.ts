import { z } from 'zod';
import { ITEMS, partsOf, placed, type MenuItem } from '../../menu.ts';
import { readMenuBlueprint } from '../blueprints/blueprint-read.ts';
import type { Access } from '../access/access-types.ts';
import type { EntryData, Project } from '../content/entry-types.ts';
import { MOST_CHOICES } from '../content/related.ts';
import { newSetFields } from '../globals/set-answers.ts';
import type { KnownSet, SetsApi } from '../globals/sets-context.ts';
import { BROKEN_ITEMS, findUnknown, itemsOf, listTargets, MENUS_KIND } from './menus.ts';
import { originOnly, outdatedFields } from '../content/translations.ts';
import type { MenuDetails, MenuRowDetails, MenuTexts, TargetChoices } from './menus-types.ts';

/** What the drafts and the live files of the menu link to. */
function linkedIds(known: KnownSet): Set<string> {
	const files = [...known.versions.values()].flatMap(({ live, draft }) => [live, draft]);
	return new Set(
		files
			.flatMap((file) => (file ? placed(itemsOf(file.data)) : []))
			.flatMap(({ item }) => [item.entry, item.term])
			.filter((id) => id !== undefined),
	);
}

/** By typing, or by `id` for items that came into the form after the menu was opened. */
async function findTargets(
	project: Project,
	access: Access,
	locale: string,
	query: URLSearchParams,
): Promise<TargetChoices> {
	const { targets } = await listTargets(project, access, locale);
	const ids = new Set(query.getAll('id'));
	if (ids.size > 0) return { targets: targets.filter(({ id }) => ids.has(id)), more: false };
	const kind = query.get('kind');
	const search = (query.get('search') ?? '').trim().toLowerCase();
	const found = targets.filter(
		(target) =>
			target.kind === kind &&
			`${target.group}: ${target.title}\n${decodeURI(target.address ?? '')}`
				.toLowerCase()
				.includes(search),
	);
	return { targets: found.slice(0, MOST_CHOICES), more: found.length > MOST_CHOICES };
}

const workingCopy = (known: KnownSet, locale: string): EntryData => {
	const versions = known.versions.get(locale);
	return (versions?.draft ?? versions?.live)?.data ?? {};
};
const originOf = ({ locales }: KnownSet) => locales[0]!.locale;

function textsOf(known: KnownSet): MenuTexts[] {
	const origin = known.versions.get(originOf(known));
	const locked = originOnly(known.blueprint);
	const idsOf = (handles: string[]) => [
		...new Set(handles.flatMap((handle) => partsOf(handle)?.[0] ?? [])),
	];
	return known.locales.map(({ locale }) => {
		const data = workingCopy(known, locale);
		const isLabel = (handle: string) => partsOf(handle)?.[1] === 'label' && data[handle] !== '';
		return {
			locale,
			filled: idsOf(Object.keys(data).filter(isLabel)),
			outdated:
				locale === originOf(known)
					? []
					: idsOf(Object.keys(outdatedFields(data, origin?.live?.data, locked))),
		};
	});
}

export const MENUS_API: SetsApi = {
	kind: MENUS_KIND,
	choices: { area: 'targets', find: findTargets },
	section: 'navigation',
	title: 'Navigation',
	create: z
		.strictObject({ ...newSetFields, maxDepth: z.number().int().min(1).max(5) })
		.transform(({ maxDepth, ...set }) => ({
			...set,
			blueprint: { max_depth: maxDepth, item_fields: [] },
		})),
	async describeRow({ root }, known): Promise<MenuRowDetails> {
		return {
			items: placed(itemsOf(workingCopy(known, originOf(known)))).length,
			maxDepth: (await readMenuBlueprint(root, known.set.handle)).maxDepth,
		};
	},
	async describeView(project, access, known, locale): Promise<MenuDetails> {
		const { maxDepth, itemFields } = await readMenuBlueprint(project.root, known.set.handle);
		const { targets, sources } = await listTargets(project, access, locale);
		const linked = linkedIds(known);
		return {
			maxDepth,
			itemFields,
			targets: targets.filter(({ id }) => linked.has(id)),
			hasTerms: targets.some(({ kind }) => kind === 'term'),
			sources,
			texts: textsOf(known),
		};
	},
	async refuse(project, access, known, locale, changes) {
		if (!changes[ITEMS]) return [];
		let items: MenuItem[];
		try {
			items = itemsOf(changes);
		} catch {
			// A preview has no other check, and the page would fail.
			return [{ handle: ITEMS, message: BROKEN_ITEMS }];
		}
		const versions = known.versions.get(locale);
		const before = [versions?.live, versions?.draft].flatMap((file) =>
			file ? itemsOf(file.data) : [],
		);
		const targets = await listTargets(project, access, locale);
		return findUnknown(targets, items, before).map(({ key }) => ({
			handle: `${key}.link`,
			message: 'Choose where this item leads: there is no such page, entry or collection',
		}));
	},
};
