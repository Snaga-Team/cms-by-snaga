import type { MenuItem } from '../../menu.ts';
import {
	elementsIn,
	isComposition,
	mapTexts,
	textsIn,
	type CompositionNode,
} from '../../composition.ts';
import type { RichText, RichTextNode } from '../../rich-text.ts';
import { isValues } from '../../structure.ts';
import { readAddresses } from '../content/addresses.ts';
import { saveDraft } from '../content/drafts.ts';
import { EntryConflictError } from '../content/entry-errors.ts';
import { listRefs, loadEntry, originOf } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { inWriteQueue } from '../storage/files.ts';
import { listCollections } from '../storage/collections.ts';
import { SetConflictError, saveSetDraft } from '../globals/global-changes.ts';
import { loadSet } from '../globals/globals.ts';
import { itemsOf } from '../navigation/menus.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { addressHash } from './address-keys.ts';
import { addToJournal, readJournals, type Journal } from './journal.ts';
import { refOf } from './report.ts';

/**
 * Entries by the address hashes they had on the old site, the first one for each. One that is not
 * there any more does not count: after an undo another import can have made the entry again.
 */
export async function ownersOf(
	root: string,
	journals: readonly Journal[],
): Promise<Map<string, string>> {
	const owners = new Map<string, string>();
	const existing = new Map<string, ReadonlySet<string>>();
	const exists = async (entry: string, locale: string) => {
		const { collection, key } = refOf(entry, locale);
		if (!existing.has(collection)) {
			const refs = await listRefs(root, collection);
			existing.set(collection, new Set(refs.map((ref) => `${ref.key}.${ref.locale}`)));
		}
		return existing.get(collection)!.has(`${key}.${locale}`);
	};
	for (const journal of journals) {
		for (const item of journal.items) {
			if (!('entry' in item) || !item.addresses) continue;
			if (!(await exists(item.entry, journal.locale))) continue;
			for (const hash of item.addresses) if (!owners.has(hash)) owners.set(hash, item.entry);
		}
	}
	return owners;
}

/**
 * Items of a menu whose address is now an entry of the import. One that leads to a place on the page
 * keeps an address, the new one: an item that is an entry cannot name a place.
 */
async function relinkedItems(
	items: readonly MenuItem[],
	owners: ReadonlyMap<string, string>,
	addressTo: (entry: string) => Promise<string | undefined>,
): Promise<{ items: MenuItem[]; changed: boolean }> {
	let changed = false;
	const visit = (list: readonly MenuItem[]): Promise<MenuItem[]> =>
		Promise.all(
			list.map(async (item) => {
				const children = item.items && { items: await visit(item.items) };
				const { url = '' } = item;
				const owner = owners.get(addressHash(url) ?? '');
				if (owner === undefined) return { ...item, ...children };
				const { url: _old, items: _own, ...rest } = item;
				const place = fragmentOf(url);
				if (!place) {
					changed = true;
					return { ...rest, entry: owner, ...children };
				}
				const address = await addressTo(owner);
				if (address === undefined) return { ...item, ...children };
				changed = true;
				return { ...rest, url: `${address}${place}`, ...children };
			}),
		);
	return { items: await visit(items), changed };
}

/** Every address in the links of a text, in their order. */
function hrefsIn(value: RichText): string[] {
	const found: string[] = [];
	const visit = (node: RichTextNode) => {
		for (const mark of node.marks ?? []) {
			const href = mark.type === 'link' ? mark.attrs?.href : undefined;
			if (typeof href === 'string') found.push(href);
		}
		node.content?.forEach(visit);
	};
	value.content.forEach(visit);
	return found;
}

const isUse = (one: unknown): one is { url: string } =>
	isValues(one) && typeof one.url === 'string';

/** The addresses in the links of elements, such as the one of a button. */
export const urlsIn = (value: unknown): string[] =>
	isComposition(value)
		? elementsIn(value).flatMap(({ node }) =>
				Object.values(node.props ?? {})
					.flatMap((prop) => (Array.isArray(prop) ? prop : []))
					.filter(isUse)
					.map(({ url }) => url),
			)
		: [];

/** The same elements with the links that `to` names changed. */
function relinkedElements(
	nodes: readonly CompositionNode[],
	to: ReadonlyMap<string, string>,
): CompositionNode[] {
	const next = (one: unknown) =>
		isUse(one) && to.has(one.url) ? { ...one, url: to.get(one.url)! } : one;
	return nodes.map((node) => ({
		...node,
		...(node.props && {
			props: Object.fromEntries(
				Object.entries(node.props).map(([name, prop]) => [
					name,
					Array.isArray(prop) ? prop.map(next) : prop,
				]),
			),
		}),
		...(node.slots && {
			slots: Object.fromEntries(
				Object.entries(node.slots).map(([name, inside]) => [name, relinkedElements(inside, to)]),
			),
		}),
	}));
}

const fragmentOf = (url: string) => (URL.canParse(url) ? new URL(url).hash : '');

/** The same text with the links that `to` names changed. */
function relinked(value: RichText, to: ReadonlyMap<string, string>): RichText {
	const visit = (node: RichTextNode): RichTextNode => {
		let next = node;
		if (node.marks?.some((mark) => mark.type === 'link')) {
			next = {
				...next,
				marks: node.marks.map((mark) => {
					const href = mark.type === 'link' ? mark.attrs?.href : undefined;
					const address = typeof href === 'string' ? to.get(href) : undefined;
					if (address === undefined) return mark;
					return { ...mark, attrs: { ...mark.attrs, href: address } };
				}),
			};
		}
		if (node.content) next = { ...next, content: node.content.map(visit) };
		return next;
	};
	return { type: 'doc', content: value.content.map(visit) };
}

/**
 * A link of a text to an address of the old site is changed to the new address of its entry, once
 * that entry exists: in this import, or in an earlier one. Only the drafts that nobody has edited
 * since the import are changed, the same as for files. A link to an entry that is not here stays.
 */
export async function relinkEntries(
	project: Project,
	locale: string,
): Promise<{ changed: number }> {
	const { root, config } = project;
	const journals = (await readJournals(root)).filter((journal) => journal.locale === locale);
	const owners = await ownersOf(root, journals);
	if (owners.size === 0) return { changed: 0 };
	let changed = 0;
	const collections = await listCollections(root);
	const placesIn = new Map<string, ReturnType<typeof readAddresses>>();
	const addressOf = new Map<string, Promise<string | undefined>>();
	const findAddress = async (entry: string): Promise<string | undefined> => {
		const ref = refOf(entry, locale);
		const content = await loadEntry(root, ref);
		const collection = collections.find(({ handle }) => handle === ref.collection);
		if (!content || !collection) return undefined;
		if (!placesIn.has(ref.collection)) {
			placesIn.set(ref.collection, readAddresses(project, collection));
		}
		const { live, planned } = await placesIn.get(ref.collection)!;
		return (
			(content.live && live(ref, content.live.data.slug)) ??
			planned(ref, (content.draft ?? content.live)?.data.slug)
		);
	};
	/** The new address of an entry. A page has those above it in its address. */
	const addressTo = (entry: string): Promise<string | undefined> => {
		if (!addressOf.has(entry)) addressOf.set(entry, findAddress(entry));
		return addressOf.get(entry)!;
	};
	if (locale === originOf(project)) {
		for (const journal of journals) {
			for (const item of journal.items) {
				if (!('menu' in item) || item.version === undefined) continue;
				const current = await loadSet(root, MENUS_KIND, item.menu, locale);
				const draft = current?.live ? undefined : current?.draft;
				if (!draft || draft.version !== item.version) continue;
				let tree: MenuItem[];
				try {
					tree = itemsOf(draft.data);
				} catch {
					continue;
				}
				const next = await relinkedItems(tree, owners, addressTo);
				if (!next.changed) continue;
				try {
					const saved = await saveSetDraft(
						project,
						MENUS_KIND,
						item.menu,
						locale,
						{ items: next.items },
						{ draft: draft.version },
					);
					await addToJournal(root, journal.id, [{ ...item, version: saved?.draft?.version }]);
					changed++;
				} catch (error) {
					if (!(error instanceof SetConflictError)) throw error;
				}
			}
		}
	}

	for (const journal of journals) {
		for (const item of journal.items) {
			if (!('entry' in item) || item.version === undefined) continue;
			const ref = refOf(item.entry, locale);
			const content = await loadEntry(root, ref);
			const draft = content?.live ? undefined : content?.draft;
			// Somebody has edited it since: the link is theirs to change.
			if (!draft || draft.version !== item.version) continue;
			const changes: Record<string, unknown> = {};
			for (const [field, value] of Object.entries(draft.data)) {
				const to = new Map<string, string>();
				for (const href of [...textsIn(value).flatMap(hrefsIn), ...urlsIn(value)]) {
					const owner = owners.get(addressHash(href) ?? '');
					if (owner === undefined || to.has(href)) continue;
					// A link to a place on its own page needs no address.
					const place = fragmentOf(href);
					const address = owner === item.entry && place ? '' : await addressTo(owner);
					if (address !== undefined) to.set(href, `${address}${place}`);
				}
				if (to.size === 0) continue;
				const texts = mapTexts(value, (text) => relinked(text, to));
				changes[field] = isComposition(texts) ? relinkedElements(texts, to) : texts;
			}
			if (Object.keys(changes).length === 0) continue;
			try {
				await inWriteQueue(async () => {
					const saved = await saveDraft(project, ref, changes, {
						live: undefined,
						draft: draft.version,
					});
					await addToJournal(root, journal.id, [{ ...item, version: saved.draft!.version }]);
				});
				changed++;
			} catch (error) {
				if (!(error instanceof EntryConflictError)) throw error;
			}
		}
	}
	return { changed };
}
