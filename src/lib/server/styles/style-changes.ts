import { readFile, rename, rm } from 'node:fs/promises';
import { own } from '../../composition.ts';
import { isStyleHandle } from '../../theme.ts';
import type { Access } from '../access/access.ts';
import { componentsOf } from '../visual/components.ts';
import { invalid } from '../content/entry-errors.ts';
import { serialize, type EntryData, type Project } from '../content/entry-files.ts';
import type { SeenVersions, Versions } from '../content/entry-types.ts';
import { inWriteQueue, writeAll, writeFileAtomic } from '../storage/files.ts';
import {
	ImpactChangedError,
	requireNoErrors,
	requireSeen,
	SetNotFoundError,
} from '../globals/global-changes.ts';
import { fontErrors } from './site-fonts.ts';
import {
	definedIn,
	definitionErrors,
	hasValue,
	loadStyle,
	policyErrors,
	stylePath,
	swapStyles,
	themeOf,
	variableErrors,
	variableFrom,
	type StyleKind,
} from './shared-styles.ts';
import { findStyleUsage, reviewStyle, reviewVariables } from './style-impact.ts';

/** Whether there is something to change, even if no file says so yet. */
export async function hasStyle(root: string, kind: StyleKind, handle: string): Promise<boolean> {
	if (!isStyleHandle(handle)) return false;
	if (kind === 'components') {
		const parts = own(componentsOf(root), handle)?.styles ?? {};
		if (Object.keys(parts).length > 0) return true;
	}
	if (kind === 'variables' && themeOf(root).variables.has(handle)) return true;
	return (await loadStyle(root, kind, handle)) !== undefined;
}
async function requireStyle(root: string, kind: StyleKind, handle: string) {
	if (!(await hasStyle(root, kind, handle))) throw new SetNotFoundError('No such style');
	return loadStyle(root, kind, handle);
}

/** Checks everything that does not depend on the rest of the site. */
export function requireDefinition(
	root: string,
	kind: StyleKind,
	handle: string,
	data: EntryData,
	known: readonly (EntryData | undefined)[] = [],
) {
	const errors = definitionErrors(root, kind, handle, data);
	if (kind === 'variables') {
		const next = variableFrom(themeOf(root).variables.get(handle), data, handle);
		if (next) errors.push(...variableErrors(next));
		else errors.push({ handle: 'value', message: 'Give it a value' });
	}
	errors.push(
		...policyErrors(
			themeOf(root).policies,
			known.flatMap((one) => definedIn(kind, one)),
			definedIn(kind, data),
		).map((message) => ({ handle: 'styles', message })),
	);
	requireNoErrors(errors);
}

export function createStyle(
	{ root }: Project,
	kind: StyleKind,
	handle: string,
	data: EntryData,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		if (kind === 'components') throw new SetNotFoundError('A component comes from the code');
		if (!isStyleHandle(handle) || handle === 'constructor') {
			throw invalid('title', 'Choose a name that starts with a letter');
		}
		if (await hasStyle(root, kind, handle)) throw invalid('title', 'Another one has this name');
		requireDefinition(root, kind, handle, data);
		requireNoErrors(await fontErrors(root, data));
		await writeFileAtomic(stylePath(root, kind, handle, 'draft'), serialize(data));
		return loadStyle(root, kind, handle);
	});
}

export function saveStyle(
	{ root }: Project,
	kind: StyleKind,
	handle: string,
	data: EntryData,
	seen: SeenVersions,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		const current = await requireStyle(root, kind, handle);
		requireSeen(current, seen);
		requireDefinition(root, kind, handle, data, [current?.live?.data, current?.draft?.data]);
		requireNoErrors(await fontErrors(root, data));
		await writeFileAtomic(stylePath(root, kind, handle, 'draft'), serialize(data));
		return loadStyle(root, kind, handle);
	});
}

/** Goes back to what is published. A class that never was has only its draft. */
export function discardStyle(
	{ root }: Project,
	kind: StyleKind,
	handle: string,
	seen: SeenVersions,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		const current = await requireStyle(root, kind, handle);
		requireSeen(current, seen);
		const hasBase = kind === 'components' || themeOf(root).variables.has(handle);
		if (!current?.live && !(kind !== 'classes' && hasBase)) {
			throw invalid('', 'Nothing is published to go back to');
		}
		await rm(stylePath(root, kind, handle, 'draft'), { force: true });
		return loadStyle(root, kind, handle);
	});
}

/** Makes the draft live. Pages and their drafts stay as they are. */
export function publishStyle(
	project: Project,
	access: Access,
	kind: StyleKind,
	handle: string,
	seen: string,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		const { root } = project;
		const versions = await requireStyle(root, kind, handle);
		const review = await reviewStyle(project, access, kind, handle);
		if (review?.seen !== seen) throw new ImpactChangedError('Something changed after the review');
		requireNoErrors(review.errors);
		if (!versions?.draft) return versions;
		const [draft, live] = [
			stylePath(root, kind, handle, 'draft'),
			stylePath(root, kind, handle, 'live'),
		];
		const { data } = versions.draft;
		const isReset =
			kind === 'components'
				? definedIn(kind, data).length === 0
				: kind === 'variables' && themeOf(root).variables.has(handle) && !hasValue(data);
		if (isReset) {
			// The code of the site decides again. Cut off in between, only a draft without values is left.
			await rm(live, { force: true });
			await rm(draft);
		} else await rename(draft, live);
		return loadStyle(root, kind, handle);
	});
}

/**
 * Makes all drafts of variables live at once, or none of them. Those that someone else edits now
 * stay drafts: the review has named them.
 */
export function publishVariables(
	project: Project,
	access: Access,
	userId: string,
	seen: string,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const review = await reviewVariables(project, access, userId, (id) => id);
		if (review.seen !== seen) throw new ImpactChangedError('Something changed after the review');
		requireNoErrors([...review.errors, ...review.variables.flatMap(({ errors }) => errors)]);
		const files = await Promise.all(
			review.variables.map(async ({ handle }) => {
				const { live, draft } = (await loadStyle(root, 'variables', handle))!;
				const path = stylePath(root, 'variables', handle, 'draft');
				return {
					live: { path: stylePath(root, 'variables', handle, 'live'), version: live?.version },
					draft: { path, text: await readFile(path, 'utf8') },
					isReset: themeOf(root).variables.has(handle) && !hasValue(draft!.data),
				};
			}),
		);
		const resets = files.filter(({ isReset, live }) => isReset && live.version !== undefined);
		await swapStyles(root, () =>
			writeAll(
				files.flatMap(({ live, draft, isReset }) => {
					if (isReset && live.version === undefined) return [];
					// Without a value it already means the one of the code, and it can be put back.
					return [{ ...live, text: isReset ? serialize({}) : draft.text }];
				}),
				async () => {
					const removed: { path: string; text: string }[] = [];
					try {
						for (const { draft } of files) {
							await rm(draft.path);
							removed.push(draft);
						}
					} catch (error) {
						for (const { path, text } of removed) await writeFileAtomic(path, text);
						throw error;
					}
				},
			),
		);
		// Only tidies up: an empty file and no file mean the same.
		for (const { live } of resets) await rm(live.path, { force: true }).catch(() => undefined);
	});
}

/** Only what nothing has, not even a draft. A variable of the developer stays in the code. */
export function deleteStyle(
	project: Project,
	access: Access,
	kind: StyleKind,
	handle: string,
	seen: SeenVersions,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const current = await requireStyle(root, kind, handle);
		requireSeen(current, seen);
		if (kind === 'components' || themeOf(root).variables.has(handle)) {
			throw invalid('', 'It comes from the code of the site');
		}
		const { isUsed } = await findStyleUsage(project, access, kind, handle);
		if (isUsed) throw invalid('', 'It is still in use');
		// The draft first: cut off in between, the published one stays as it was.
		await rm(stylePath(root, kind, handle, 'draft'), { force: true });
		await rm(stylePath(root, kind, handle, 'live'), { force: true });
	});
}
