import { z } from 'zod';

const localePattern = /^[a-z]{2}(-[A-Z]{2})?$/;
const prefixPattern = /^(\/[a-z0-9-]+)*$/;

export const siteSchema = z.object({
	/** Also the locale segment in file names: `<key>.<locale>.yaml`. */
	locale: z.string().regex(localePattern),
	/** URL prefix without a trailing slash. Empty for the origin site and with a domain. */
	prefix: z.string().regex(prefixPattern),
	/** A domain of its own, as in the browser: `https://studio.fr`. Never one of the origin site. */
	domain: z
		.string()
		.refine((domain) => parseDomain(domain) === domain, 'Use an address such as https://studio.fr')
		.optional(),
});
export type Site = z.infer<typeof siteSchema>;

const placeOf = ({ prefix, domain = '' }: Site) => domain.replace(/^https?:\/\//, '') + prefix;
const allDiffer = (values: string[]) => new Set(values).size === values.length;

/** The first site is the origin: other locales inherit its values. */
export const sitesSchema = z
	.array(siteSchema)
	.min(1)
	.refine((sites) => allDiffer(sites.map(({ locale }) => locale)), 'Duplicate locale')
	.refine((sites) => allDiffer(sites.map(placeOf)), 'Duplicate prefix')
	.refine((sites) => !sites[0]?.domain, 'The domain of the first site is ORIGIN')
	.refine((sites) => sites.every(({ domain, prefix }) => !domain || !prefix), {
		message: 'A site with a domain has no prefix',
	});

/** Undefined for what is not a domain. `https` unless the person says otherwise. */
export function parseDomain(text: string): string | undefined {
	const wanted = text.trim().replace(/\/$/, '');
	const url = URL.parse(/^https?:\/\//i.test(wanted) ? wanted : `https://${wanted}`);
	if (!url || !wanted || url.username || url.password) return undefined;
	const isBare = url.pathname === '/' && !url.search && !url.hash && !/[/?#\s]$/.test(wanted);
	return isBare && /^[a-z0-9.-]+$/.test(url.hostname) ? url.origin : undefined;
}

/** `/fr/` and `fr` are `/fr`. */
export function parsePrefix(text: string): string | undefined {
	const parts = text.trim().toLowerCase().split('/').filter(Boolean);
	const prefix = parts.map((part) => `/${part}`).join('');
	return prefixPattern.test(prefix) ? prefix : undefined;
}

export const hostOf = (domain: string) => domain.replace(/^https?:\/\//, '');

/** Addresses under these belong to the CMS and to SvelteKit. */
const reserved = new Set(['admin', '_app', '_assets']);

interface SiteProblem {
	/** `fr.prefix`. */
	handle: string;
	message: string;
}
/**
 * A list that a person has made. `primary`: the address of the origin site. `before`: the list as it
 * was, so that the language that was changed gets the blame and not the one it collides with.
 */
export function siteProblems(
	sites: readonly Site[],
	origin: string,
	primary: string,
	nameOf: (locale: string) => string,
	before: readonly Site[] = [],
): SiteProblem[] {
	const problems: SiteProblem[] = [];
	const add = (locale: string, part: string, message: string) =>
		problems.push({ handle: `${locale}.${part}`, message });
	if (sites[0]?.locale !== origin) {
		add(origin, 'locale', `${nameOf(origin)} is the origin. Other languages inherit from it.`);
	}
	const locales = new Set<string>();
	const places = new Map<string, string>();
	const isNew = (site: Site) =>
		Number(!before.some((old) => old.locale === site.locale && placeOf(old) === placeOf(site)));
	for (const site of sites.toSorted((one, other) => isNew(one) - isNew(other))) {
		const { locale, prefix, domain } = site;
		if (locales.has(locale)) add(locale, 'locale', `${nameOf(locale)} is already here`);
		locales.add(locale);
		const part = domain === undefined ? 'prefix' : 'domain';
		if (domain !== undefined) {
			if (locale === origin) {
				add(locale, part, 'The server sets the domain of the origin');
				continue;
			}
			if (parseDomain(domain) !== domain) {
				add(locale, part, 'Enter a domain, such as studio.fr');
				continue;
			}
			if (hostOf(domain) === URL.parse(primary)?.host) {
				add(locale, part, 'The origin uses this domain. Use a prefix instead.');
				continue;
			}
		} else if (reserved.has(prefix.split('/')[1] ?? '')) {
			add(locale, part, 'The CMS uses this address');
			continue;
		}
		const place = placeOf(site);
		const other = places.get(place);
		if (other) {
			add(
				locale,
				part,
				place
					? `${nameOf(other)} already uses ${place}`
					: `${nameOf(other)} has no prefix, so this language needs one`,
			);
		} else places.set(place, locale);
	}
	return problems;
}

// ——— Addresses ———

/**
 * An address of a page is a path, or a full one on a site with a domain of its own. So the same path
 * on two domains is two addresses, and both can be put into a link as they are. `path` is encoded.
 */
export const addressOn = ({ domain = '' }: Pick<Site, 'domain'>, path: string) => domain + path;
export const homeOf = (site: Site) => addressOn(site, site.prefix || '/');

/** The part after the domain. */
export function pathOf(address: string): string {
	return address.replace(/^https?:\/\/[^/]+/, '') || '/';
}
/** The domain of a full address. Undefined for a path. */
export const domainOf = (address: string): string | undefined =>
	/^https?:\/\/[^/]+/.exec(address)?.[0];

/** The site with this host of its own. */
export const siteWithHost = <T extends Pick<Site, 'domain'>>(
	sites: readonly T[],
	host: string | undefined,
): T | undefined =>
	host === undefined
		? undefined
		: sites.find(({ domain }) => domain !== undefined && hostOf(domain) === host.toLowerCase());

/** Whose page stands at the address, by its domain and its prefix. */
export function siteAt(sites: readonly Site[], address: string): Site {
	const own = siteWithHost(sites, domainOf(address) && hostOf(domainOf(address)!));
	if (own) return own;
	const path = `${pathOf(address)}/`;
	const [best] = sites
		.filter(({ domain, prefix }) => !domain && path.startsWith(`${prefix}/`))
		.sort((a, b) => b.prefix.length - a.prefix.length);
	return best ?? sites[0]!;
}
