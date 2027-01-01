import { hashOf } from '../storage/files.ts';

/** What WordPress shows at `/` with these is a list, not the home page. */
const LISTS = ['cat', 'tag', 'taxonomy', 'post_type', 'author', 'm', 's', 'feed', 'attachment_id'];

/**
 * What an address of the old site is called in the import: its host without `www`, and its path
 * without the last slash. Without a path the query says what it is: `?p=` and `?page_id=` have the
 * id of WordPress, and `?cat=3` or a search is not the home page. Any other query and the fragment
 * do not count. Undefined for what is not a web address.
 */
export function addressKey(url: string): string | undefined {
	if (!URL.canParse(url)) return undefined;
	const { protocol, hostname, pathname, searchParams } = new URL(url);
	if (protocol !== 'https:' && protocol !== 'http:') return undefined;
	const host = hostname.toLowerCase().replace(/^www\./, '');
	if (pathname === '/') {
		const id = searchParams.get('p') ?? searchParams.get('page_id');
		if (id && /^\d+$/.test(id)) return `${host}?p=${id}`;
		const list = LISTS.find((name) => searchParams.has(name));
		if (list) return `${host}?${list}=${searchParams.get(list)}`;
	}
	return `${host}${pathname.replace(/\/+$/, '')}`;
}

/** What the journal keeps instead of the address: a hash, so no address of the source is in it. */
export const addressHash = (url: string): string | undefined => {
	const key = addressKey(url);
	return key === undefined ? undefined : hashOf(key);
};

/** Whether an address is on the site: its host, with or without a path. */
export function isOnSite(url: string, site: string): boolean {
	const host = addressKey(site);
	const key = addressKey(url);
	if (!host || !key) return false;
	return key === host || key.startsWith(`${host}/`) || key.startsWith(`${host}?`);
}

/** The addresses of an entry of WordPress: its permalink and its id. */
export function addressHashesOf(
	{ link, id }: { link: string; id: string },
	site: string,
): string[] {
	const shortLink = URL.canParse(site) ? new URL(`/?p=${id}`, site).href : '';
	const found = [link, shortLink].map(addressHash);
	return [...new Set(found.filter((hash): hash is string => hash !== undefined))];
}
