import { stubOf, stubsIn, type RichTextNode, type RichTextStub } from '../../rich-text.ts';
import { mapTexts, textsIn } from '../../composition.ts';
import { saveDraft } from '../content/drafts.ts';
import { EntryConflictError } from '../content/entry-errors.ts';
import { loadEntry } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { hashOf, inWriteQueue } from '../storage/files.ts';
import { addToJournal, type JournalItem } from './journal.ts';
import { draftsIn, refOf } from './report.ts';
import type { StubGroup, StubRemoval } from './import-types.ts';

/**
 * Stubs are the blocks of the old site that did not move. Those with the same name and source are
 * one group, and removing a group takes its stubs out of every entry of the import. Only the stubs
 * go: the rest of each text stays as it is, and the draft is saved against the version it was read.
 */
export const stubKey = ({ name, source }: RichTextStub): string =>
	hashOf(JSON.stringify([name, source])).slice(0, 16);

interface StubsContext {
	project: Project;
	/** Id of the import. */
	id: string;
	locale: string;
	items: readonly JournalItem[];
}

/** The stubs in the drafts of the import, by group. */
export async function stubGroups({ project, locale, items }: StubsContext): Promise<StubGroup[]> {
	const { root } = project;
	const groups = new Map<string, StubGroup>();
	for (const entry of draftsIn(items).keys()) {
		const draft = (await loadEntry(root, refOf(entry, locale)))?.draft;
		if (!draft) continue;
		const found = new Map<string, number>();
		for (const value of Object.values(draft.data)) {
			for (const stub of textsIn(value).flatMap((text) => stubsIn(text))) {
				const key = stubKey(stub);
				found.set(key, (found.get(key) ?? 0) + 1);
				if (!groups.has(key)) groups.set(key, { key, ...stub, stubs: 0, entries: 0 });
			}
		}
		for (const [key, count] of found) {
			const group = groups.get(key)!;
			group.entries++;
			group.stubs += count;
		}
	}
	return [...groups.values()].sort((a, b) => b.entries - a.entries || a.name.localeCompare(b.name));
}

const withoutStub = (nodes: RichTextNode[], key: string): RichTextNode[] =>
	nodes
		.filter((node) => {
			const stub = stubOf(node);
			return !stub || stubKey(stub) !== key;
		})
		.map((node) => (node.content ? { ...node, content: withoutStub(node.content, key) } : node));

/**
 * Takes the stubs of one group out of the drafts of the import. An entry that somebody changed
 * meanwhile is not written over: it is named in `failed` and its stub stays.
 */
export async function removeStubs(
	{ project, id, locale, items }: StubsContext,
	key: string,
): Promise<StubRemoval> {
	const { root } = project;
	const lines = draftsIn(items);
	const removal: StubRemoval = { removed: 0, failed: [] };
	for (const [entry, line] of lines) {
		const ref = refOf(entry, locale);
		const draft = (await loadEntry(root, ref))?.draft;
		if (!draft) continue;
		const changes: Record<string, unknown> = {};
		for (const [field, value] of Object.entries(draft.data)) {
			if (textsIn(value).some((text) => stubsIn(text).some((stub) => stubKey(stub) === key))) {
				changes[field] = mapTexts(value, (text) =>
					stubsIn(text).some((stub) => stubKey(stub) === key)
						? { type: 'doc', content: withoutStub(text.content, key) }
						: text,
				);
			}
		}
		if (Object.keys(changes).length === 0) continue;
		try {
			await inWriteQueue(async () => {
				const saved = await saveDraft(project, ref, changes, {
					live: undefined,
					draft: draft.version,
				});
				// Taking a stub out is not an edit of a person. But one that a person has edited before
				// stays theirs: the import must never take it for untouched again.
				if (line.version !== draft.version) return;
				await addToJournal(root, id, [{ ...line, version: saved.draft!.version }]);
			});
			removal.removed++;
		} catch (error) {
			if (!(error instanceof EntryConflictError)) throw error;
			removal.failed.push({ entry, reason: 'It was changed meanwhile. Look at it first' });
		}
	}
	return removal;
}
