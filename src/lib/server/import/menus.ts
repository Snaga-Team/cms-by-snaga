import { ITEMS, isMenuUrl, type MenuItem } from '../../menu.ts';
import { canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import type { Project } from '../content/entry-types.ts';
import { createSet, saveSetDraft } from '../globals/global-changes.ts';
import { isSetHandle, loadSet } from '../globals/globals.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { addToJournal } from './journal.ts';
import { depthOf, type MenuPlan, type PlannedItem } from './wordpress/menus.ts';

/** The tree of a menu as it is kept here, with the labels of its items. */
export interface MenuContent {
	items: MenuItem[];
	labels: Record<string, string>;
	/** Items that point to an address of the old site: no entry of the import has it. */
	kept: string[];
	maxDepth: number;
}

/**
 * The tree of a plan with the entries that have its addresses (`owners`: hash → entry). An item
 * without an entry leads to its term, or keeps its old address. One with an address that is not safe goes.
 */
export function menuContentOf(
	plan: readonly PlannedItem[],
	owners: ReadonlyMap<string, string>,
): MenuContent {
	const labels: Record<string, string> = {};
	const kept: string[] = [];
	const visit = (planned: readonly PlannedItem[]): MenuItem[] =>
		planned.flatMap((item) => {
			const entry = item.hashes.map((hash) => owners.get(hash)).find(Boolean);
			const children = visit(item.children);
			let node: MenuItem | undefined;
			const inside = children.length > 0 ? { items: children } : {};
			if (entry !== undefined) node = { id: item.id, entry, ...inside };
			else if (item.term !== undefined) node = { id: item.id, term: item.term, ...inside };
			else if (item.url === undefined) node = { id: item.id, ...inside };
			else if (item.url !== undefined && isMenuUrl(item.url)) {
				node = { id: item.id, url: item.url, ...inside };
				if (item.isOld) kept.push(item.label);
			}
			// The item goes, and its children stay in its place.
			if (node === undefined) return children;
			labels[`${item.id}.label`] = item.label;
			return [node];
		});
	const items = visit(plan);
	return { items, labels, kept, maxDepth: Math.min(5, Math.max(1, depthOf(plan))) };
}

/** Why a menu cannot be made, in the words of the check. Undefined when it can. */
export async function menuRefusal(
	{ root }: Project,
	access: Access,
	handle: string,
	locale: string,
): Promise<{ message: string; fix: string } | undefined> {
	if (!canSection(access, 'navigation', 'manage')) {
		const fix = 'Ask for the right to manage Navigation, or make the menu by hand.';
		return { message: 'your role does not allow to create menus', fix };
	}
	if (!isSetHandle(handle)) {
		return { message: 'its name cannot be used here', fix: 'Make the menu in Navigation by hand.' };
	}
	if (await loadSet(root, MENUS_KIND, handle, locale)) {
		const fix = 'The menu of the site stays as it is. Add what is missing in Navigation.';
		return { message: 'the site has a menu with this name', fix };
	}
	return undefined;
}

/**
 * Creates the menu of a plan as a draft, and says why not when it cannot. The journal has its
 * line before the menu, so a menu that was made is always known to the import.
 */
export async function writeMenu(
	project: Project,
	{ id, locale }: { id: string; locale: string },
	plan: MenuPlan,
	owners: ReadonlyMap<string, string>,
): Promise<{ handle?: string; reason?: string; kept: string[] }> {
	const { root } = project;
	const handle = plan.slug;
	const content = menuContentOf(plan.items, owners);
	if (!isSetHandle(handle)) return { reason: 'Its name is not a handle here', kept: [] };
	if (await loadSet(root, MENUS_KIND, handle, locale)) {
		return { reason: 'A menu with this handle exists already', kept: [] };
	}
	await addToJournal(root, id, [{ menu: handle }]);
	await createSet(
		project,
		MENUS_KIND,
		{ handle, title: plan.title },
		{
			max_depth: content.maxDepth,
			item_fields: [],
		},
	);
	const saved = await saveSetDraft(
		project,
		MENUS_KIND,
		handle,
		locale,
		{ [ITEMS]: content.items, ...content.labels },
		{},
	);
	await addToJournal(root, id, [{ menu: handle, version: saved?.draft?.version }]);
	return { handle, kept: content.kept };
}
