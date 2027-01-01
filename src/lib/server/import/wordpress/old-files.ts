import { fileAddress } from '../to-rich-text.ts';

/** `www` is the same site. */
const nameOf = (host: string) => host.toLowerCase().replace(/^www\./, '');
/** `photo-300x200.jpg`, `photo-scaled.jpg` and `photo-e1612345678901.jpg` are made from `photo.jpg`. */
const copy = /(?:-\d+x\d+|-scaled|-rotated|-e\d{10,})+(?=\.\w+$)/;

export type OldFiles = ReturnType<typeof createOldFiles>;

/** The files of the old site, by what a text can call them. */
export function createOldFiles(address: string) {
	const site = URL.canParse(address) ? new URL(address) : undefined;
	const byId = new Map<string, string>();
	const byPath = new Map<string, string>();
	const byOrigin = new Map<string, string>();
	const alts = new Map<string, string>();
	const byEntry = new Map<string, string[]>();

	/** Full, over https and without what Jetpack puts before it. */
	function resolve(text: string): URL | undefined {
		const clean = text.trim();
		if (!clean || !URL.canParse(clean, site?.href)) return undefined;
		let url = new URL(clean, site?.href);
		if (/^i\d\.wp\.com$/.test(url.hostname) && URL.canParse(`https:/${url.pathname}`)) {
			url = new URL(`https:/${url.pathname}`);
		}
		if (url.protocol === 'http:') url.protocol = 'https:';
		return url;
	}
	const isOwn = (url: URL) => !!site && nameOf(url.hostname) === nameOf(site.hostname);
	/** The library can be on a CDN. Others can use the same one, so its files have the host in the key. */
	const onCdn = (url: URL, path = url.pathname) => `${nameOf(url.hostname)}${path}`;

	return {
		add({ id, file, parent, alt }: { id: string; file: string; parent: string; alt?: string }) {
			const url = resolve(file);
			if (!url) return;
			byId.set(id, url.href);
			if (alt) alts.set(url.href, alt);
			const origin = url.pathname.replace(copy, '');
			// A text can call a file by the old domain also when the library is on a CDN.
			for (const [path, short] of [
				[url.pathname, origin],
				[onCdn(url), onCdn(url, origin)],
			] as const) {
				byPath.set(path, url.href);
				// Its own name wins over a guess.
				if (!byOrigin.has(short) || origin === url.pathname) byOrigin.set(short, url.href);
			}
			if (parent && parent !== '0') byEntry.set(parent, [...(byEntry.get(parent) ?? []), id]);
		},
		/** On the domain of the old site, and not on a CDN. */
		isOwn: (address: string) => URL.canParse(address) && isOwn(new URL(address)),
		/** Undefined when the export does not have it. */
		byId: (id: string) => byId.get(id),
		/** Alternative text in the library of the old site, by the address that `original` gives. */
		altOf: (url: string) => alts.get(url),
		/** Those that were uploaded from the entry. */
		of: (entry: string) => byEntry.get(entry) ?? [],
		/**
		 * The original of a picture, so that its copies in other sizes give one file. Without it in the
		 * export the address stays: cutting the size off could lead to nothing. From another domain only
		 * the files that the export lists are taken.
		 */
		original(text: string): { url: string } | { problem: 'foreign' | 'broken' } {
			const url = resolve(text);
			if (!url || !fileAddress(url.href)) return { problem: 'broken' };
			const short = url.pathname.replace(copy, '');
			if (!isOwn(url)) {
				const listed = byPath.get(onCdn(url)) ?? byOrigin.get(onCdn(url, short));
				return listed ? { url: listed } : { problem: 'foreign' };
			}
			url.search = '';
			url.hash = '';
			const known = byPath.get(url.pathname) ?? byOrigin.get(short);
			return { url: known ?? url.href };
		},
	};
}
