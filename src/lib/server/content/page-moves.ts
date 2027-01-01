import { PAGES } from '../../admin-path.ts';
import { inWriteQueue } from '../storage/files.ts';
import { placePage } from './tree.ts';
import { EntryNotFoundError, PageError, TreeChangedError } from './entry-errors.ts';
import { HOME, listEntries, readTree, writeTree } from './entry-files.ts';
import type { EntryRef, Project } from './entry-types.ts';
import { checkAddresses, cutOffMessage } from './addresses.ts';

interface Move {
	key: string;
	/** Undefined: to the top level. */
	parent: string | undefined;
	/** The page that comes after it. Undefined: the page becomes the last one. */
	before: string | undefined;
}

/**
 * Moves the page with everything inside it. The site follows at once, so `guard` learns which live
 * entries get another address. Either all of them do, or nothing changes.
 */
export function movePage(
	project: Project,
	{ key, parent, before }: Move,
	/** Version of the tree that the person saw. */
	seen: string | undefined,
	guard: (locales: string[], moved: EntryRef[]) => void,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const { tree, version } = await readTree(root);
		if (!tree.some((page) => page.key === key)) throw new EntryNotFoundError('Page not found');
		if (version !== seen) throw new TreeChangedError('The tree changed after it was opened');
		const next = placePage(tree, key, parent, before);
		if (!next)
			throw new PageError('A page cannot be moved inside itself or to a page that is gone');
		const versions = (await listEntries(root, PAGES)).filter((entry) => entry.key === key);
		const { moved, taken, cutOff } = await checkAddresses(project, { tree: next });
		guard(
			versions.map(({ locale }) => locale),
			moved,
		);
		const isHome = versions.some(({ live, draft }) =>
			[live, draft].some((file) => file?.data.slug === HOME),
		);
		if (isHome && parent !== undefined) throw new PageError('The home page stays at the top level');
		if (cutOff) throw new PageError(cutOffMessage(cutOff));
		if (taken) throw taken;
		await writeTree(root, next);
	});
}
