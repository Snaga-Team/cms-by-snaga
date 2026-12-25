/** A row of a tree, such as the one of pages, in the order on the screen. */
export interface TreeRow {
	key: string;
	place: { parent: string | undefined; depth: number };
	/** Nothing can be put inside. */
	leaf?: boolean;
}

/** Between two rows: `gap` is the number of rows above, `depth` the level in the tree. */
export interface Drop {
	gap: number;
	depth: number;
}

export interface Target {
	parent: string | undefined;
	before: string | undefined;
}

/** The row with everything inside it. */
export function branchOf<T extends TreeRow>(rows: readonly T[], key: string): T[] {
	const start = rows.findIndex((row) => row.key === key);
	if (start < 0) return [];
	const depth = rows[start]!.place.depth;
	const end = rows.findIndex((row, index) => index > start && row.place.depth <= depth);
	return rows.slice(start, end < 0 ? undefined : end);
}

/** Without the rows inside closed branches. */
export function openRows<T extends TreeRow>(
	rows: readonly T[],
	isClosed: (key: string) => boolean,
): T[] {
	const hidden = new Set<string>();
	return rows.filter(({ key, place: { parent } }) => {
		const isHidden = parent !== undefined && (hidden.has(parent) || isClosed(parent));
		if (isHidden) hidden.add(key);
		return !isHidden;
	});
}

/**
 * `rows` never include the moving branch, so a page cannot get inside itself. `limit` is the deepest
 * level for it. Where only deeper ones are possible, the place moves on in the direction of `step`.
 */
export function clampDrop(
	rows: readonly TreeRow[],
	{ gap, depth }: Drop,
	limit = Infinity,
	step: 1 | -1 = 1,
): Drop {
	let at = Math.min(Math.max(gap, 0), rows.length);
	while ((rows[at]?.place.depth ?? 0) > limit) at += step;
	const above = rows[at - 1];
	const deepest = above ? above.place.depth + (above.leaf ? 0 : 1) : 0;
	const flattest = rows[at]?.place.depth ?? 0;
	return { gap: at, depth: Math.min(Math.max(depth, flattest), deepest, limit) };
}

/** Where the row goes. `undefined` in `before` means last under this parent. */
export function targetOf(rows: readonly TreeRow[], drop: Drop): Target {
	const { gap, depth } = clampDrop(rows, drop);
	const parent = rows.slice(0, gap).findLast((row) => row.place.depth < depth);
	const next = rows[gap];
	return {
		parent: depth === 0 ? undefined : parent?.key,
		before: next?.place.depth === depth ? next.key : undefined,
	};
}

/** Where the row is now, among the rows without its branch. */
export function dropOf(rows: readonly TreeRow[], key: string): Drop {
	const at = rows.findIndex((row) => row.key === key);
	return { gap: Math.max(at, 0), depth: rows[at]?.place.depth ?? 0 };
}
