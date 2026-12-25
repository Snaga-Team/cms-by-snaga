import { stringify } from 'yaml';
import { z } from 'zod';

/** One page in the tree. Pages stand in the order in which people see them, a parent first. */
export interface Placed {
	key: string;
	/** Undefined at the top level. */
	parent: string | undefined;
}
export type Tree = readonly Placed[];

interface TreeNode {
	page: string;
	children?: TreeNode[] | undefined;
}
const nodeSchema: z.ZodType<TreeNode> = z.strictObject({
	page: z.string().regex(/^[a-z0-9-]+$/),
	children: z.lazy(() => z.array(nodeSchema)).optional(),
});
/** Of `content/pages/tree.yaml`. */
export const treeSchema = z.array(nodeSchema);

/** Puts every page right after its parent and the pages before it. Brothers keep their order. */
function arrange(pages: Tree): Placed[] {
	const byParent = Map.groupBy(pages, ({ parent }) => parent);
	const walk = (parent: string | undefined): Placed[] =>
		(byParent.get(parent) ?? []).flatMap((page) => [page, ...walk(page.key)]);
	return walk(undefined);
}

/**
 * The tree of the pages that exist. The file can be behind: it was edited by hand, or a change was
 * cut off. A page that it does not have goes to the end, a page without files is taken out.
 */
export function buildTree(nodes: TreeNode[], existing: ReadonlySet<string>): Placed[] {
	const pages: Placed[] = [];
	const seen = new Set<string>();
	const add = (list: TreeNode[], parent?: string) => {
		for (const { page, children = [] } of list) {
			// The first place counts, so a page can never be inside itself.
			if (!seen.has(page)) pages.push({ key: page, parent });
			seen.add(page);
			add(children, page);
		}
	};
	add(nodes);
	for (const key of existing) if (!seen.has(key)) pages.push({ key, parent: undefined });
	let tree = arrange(pages);
	for (const { key } of pages) if (!existing.has(key)) tree = withoutPage(tree, key);
	return tree;
}

export function serializeTree(tree: Tree): string {
	const nodes = (parent?: string): TreeNode[] =>
		tree
			.filter((page) => page.parent === parent)
			.map(({ key }) => {
				const children = nodes(key);
				return children.length > 0 ? { page: key, children } : { page: key };
			});
	return stringify(nodes());
}

/** From the nearest parent up. */
export function ancestorsOf(tree: Tree, key: string): string[] {
	const parents = new Map(tree.map((page) => [page.key, page.parent]));
	const found: string[] = [];
	for (let at = parents.get(key); at !== undefined; at = parents.get(at)) found.push(at);
	return found;
}

/** Nested pages move to the top level, next to the branch where they were. */
export function withoutPage(tree: Tree, key: string): Placed[] {
	const top = ancestorsOf(tree, key).at(-1) ?? key;
	const orphans = tree
		.filter(({ parent }) => parent === key)
		.map((page) => ({ ...page, parent: undefined }));
	return arrange(
		tree.flatMap((page) => {
			if (page.parent === key) return [];
			const own = page.key === key ? [] : [page];
			return page.key === top ? [...own, ...orphans] : own;
		}),
	);
}

/**
 * Puts the page, with everything inside it, under `parent` in front of `before`, or last. The page
 * may be new. Undefined when there is no such place, also when it is inside the page itself.
 */
export function placePage(
	tree: Tree,
	key: string,
	parent: string | undefined,
	before?: string,
): Placed[] | undefined {
	if (parent !== undefined) {
		if (parent === key || !tree.some((page) => page.key === parent)) return undefined;
		if (ancestorsOf(tree, parent).includes(key)) return undefined;
	}
	const others = tree.filter((page) => page.key !== key);
	const at = others.findIndex((page) => page.key === before && page.parent === parent);
	if (before !== undefined && at < 0) return undefined;
	return arrange(others.toSpliced(at < 0 ? others.length : at, 0, { key, parent }));
}
