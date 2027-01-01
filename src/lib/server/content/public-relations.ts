import { PAGES } from '../../admin-path.ts';
import { entryIds, linkIn, urlProblem, userIds } from '../../relations.ts';
import { valueAt } from '../../structure.ts';
import type { AccountSource } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections } from '../storage/collections.ts';
import { listLiveEntries, showLive, type LiveEntry, type LiveValues } from './live-entries.ts';
import { loadEntry, sameRef } from './entry-files.ts';
import type { Project } from './entry-types.ts';
import { readPublic } from '../storage/files.ts';
import { addressOfFile } from '../assets/public-assets.ts';
import { findTermsIn } from '../taxonomies/public-terms.ts';
import { originOnly } from './translations.ts';

/** Attributes of `<a>` and its text. */
export interface SiteLink {
	href: string;
	/** The title of the target when the link has no text of its own. */
	label: string;
	target?: '_blank';
	rel?: string;
}
export interface SiteEntry extends LiveEntry {
	/** Undefined when the collection has no route. */
	address: string | undefined;
}

const valueOf = ({ data }: LiveValues, field: string) => valueAt(data, field);

/** The live version in the locale. Drafts and missing entries are left out. */
async function readLive(project: Project, ids: string[], locale: string): Promise<SiteEntry[]> {
	const { root, config } = project;
	const originLocale = config.sites[0]!.locale;
	const collections = new Map((await listCollections(root)).map((c) => [c.handle, c]));
	const found: SiteEntry[] = [];
	for (const id of ids) {
		const [handle, key] = id.split('/') as [string, string];
		const collection = collections.get(handle);
		if (!collection) continue;
		const ref = { collection: handle, key, locale };
		const live = (await loadEntry(root, ref, readPublic))?.live;
		if (!live) continue;
		const origin =
			locale === originLocale
				? undefined
				: {
						data: (await loadEntry(root, { ...ref, locale: originLocale }, readPublic))?.live?.data,
					};
		const shown = showLive(live.data, origin, originOnly(await readBlueprint(root, collection)));
		const address = collection.route
			? (await listLiveEntries(project)).find(({ entry }) => sameRef(entry, ref))?.address
			: undefined;
		// A page under one that is not published has no address, so visitors cannot open it.
		if (handle === PAGES && !address) continue;
		found.push({ ...ref, ...shown, address });
	}
	return found;
}

export const findEntriesIn = (project: Project, entry: LiveValues, field: string) =>
	readLive(project, entryIds(valueOf(entry, field)), entry.locale);

/** Undefined while there is nothing to open: no link, or its page is not on the site. */
export async function findLink(
	project: Project,
	entry: LiveValues,
	field: string,
): Promise<SiteLink | undefined> {
	const link = linkIn(valueOf(entry, field));
	if (!link) return undefined;
	const target = await targetOf(project, entry, field);
	if (!target) return undefined;
	const rel = [
		link.new_tab && 'noopener',
		link.nofollow && 'nofollow',
		link.sponsored && 'sponsored',
	].filter(Boolean);
	return {
		href: target.href,
		label: link.label || target.title,
		...(link.new_tab && { target: '_blank' as const }),
		...(rel.length > 0 && { rel: rel.join(' ') }),
	};
}

async function targetOf(
	project: Project,
	entry: LiveValues,
	field: string,
): Promise<{ href: string; title: string } | undefined> {
	const { entry: id, term, asset, url } = linkIn(valueOf(entry, field))!;
	if (id) {
		const [found] = await readLive(project, entryIds([{ entry: id }]), entry.locale);
		return found?.address
			? { href: found.address, title: found.data.title || found.key }
			: undefined;
	}
	if (term) {
		const [found] = await findTermsIn(project, entry, field);
		return found?.address ? { href: found.address, title: found.title } : undefined;
	}
	if (asset) return addressOfFile(project, asset);
	return url && !urlProblem(url) ? { href: url, title: url } : undefined;
}

/** Names of the people in a field. An account that is gone is left out. */
export const findPeople = (accounts: AccountSource, entry: LiveValues, field: string) =>
	userIds(valueOf(entry, field)).flatMap((id) => {
		const account = accounts.account(id);
		return account ? [{ name: account.name }] : [];
	});
