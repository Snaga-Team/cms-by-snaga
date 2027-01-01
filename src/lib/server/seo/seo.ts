import { assetUses } from '../../asset-types.ts';
import { CLOSED, robotsContent } from '../../indexing.ts';
import { PAGE_PARAM } from '../../list-pages.ts';
import type { JsonLd } from '../../json-ld.ts';
import type { AccountSource } from '../access/access-types.ts';
import type { SeoDefaults } from '../storage/collections.ts';
import type { Project } from '../content/entry-types.ts';
import { readPublic } from '../storage/files.ts';
import { findIcon, type SiteSocialImage } from '../assets/public-assets.ts';
import { createCards } from './seo-cards.ts';
import { createLookups } from './seo-lookups.ts';
import type { SeoSubject } from './seo-owners.ts';
import { readSeo, type SeoSettings } from './seo-settings.ts';
import type { XCard } from './seo-options.ts';
import { createStructured } from './seo-structured.ts';
import { createTexts } from './seo-texts.ts';
import type { SeoOwner } from './seo-types.ts';
import { isIndexingLocked, visibilityOf } from './site-index.ts';

/** The second page of a list and the next ones: each is a page of its own for search engines. */
interface ListPage {
	number: number;
	/** `Page` in the language of the page. */
	name: string;
}
/** What a social network shows next to a link. */
interface SiteCard {
	title: string;
	description: string | undefined;
	image: SiteSocialImage | undefined;
}
/** What `<Metadata>` from `@snaga/cms/site` puts in `<head>`. */
export interface SiteMetadata {
	title: string;
	/** Undefined: the page has none, and a search engine makes one from its text. */
	description: string | undefined;
	icon: string | undefined;
	siteName: string;
	/** Open Graph. */
	social: SiteCard;
	x: SiteCard & { card: XCard; account: string | undefined };
	/** Where search engines should find the page. Undefined while it has no address. */
	canonical: string | undefined;
	/** For the metatag `robots`. */
	robots: string;
	/** All versions of the page by language, with this one. Empty without translations. */
	alternates: { locale: string; href: string }[];
	/** Proofs for search engines that the site is ours. Only on home pages. */
	verification: { name: string; content: string }[];
	/** Structured data: one tag for each. */
	schemas: JsonLd[];
}
/** A property that the page has no value for. */
export interface SchemaGap {
	type: string;
	label: string;
	/** Without it search engines get no such schema for this page. */
	isRequired: boolean;
}

/**
 * The only place that works out metadata: the site, the form of an entry and every preview ask it.
 * An own text of the page goes first, then the settings of its collection or taxonomy, and then those
 * of the site. A text of the origin locale stands in on every level. `settings` and `edited` can be
 * ones that nobody has saved yet.
 */
export function describePages(
	project: Project,
	people: AccountSource,
	settings: SeoSettings,
	edited?: { owner: SeoOwner; defaults: SeoDefaults },
) {
	const lookups = createLookups(project, settings, edited);
	const texts = createTexts(project, people, settings, lookups);
	const cards = createCards(project, settings, lookups, texts);
	const structured = createStructured(project, settings, lookups, texts, cards);
	const { defaultsOf, openIndex, isHome } = lookups;
	const { general, custom, siteName, siteNameBehind, descriptionBehind } = texts;
	const { image, card, xSettings } = cards;

	/** What the page asks of search engines, wherever that is decided. The environment is not here. */
	async function indexing(page: SeoSubject, siteUrl?: string) {
		const { addressOf, canonicalOf, alternatesOf } = await openIndex(siteUrl);
		const isTerm = 'taxonomy' in page;
		const { locale } = page;
		const address = isTerm ? page.address : addressOf(page);
		const chosen = isTerm ? undefined : page.data.canonical;
		const canonical = address && canonicalOf(chosen, locale, address);
		const visibility = visibilityOf(settings, await defaultsOf(page), isTerm ? {} : page.data);
		return {
			visibility,
			canonical,
			isOwn: canonical === address,
			alternates: address && visibility.index && canonical === address ? alternatesOf(address) : [],
		};
	}

	/** `siteUrl` makes addresses complete: search engines and networks do not take others. */
	async function metadata(
		page: SeoSubject,
		siteUrl?: string,
		listPage?: ListPage,
		/** What a visitor has searched for is no page for search engines. */
		isAnswer = false,
	): Promise<SiteMetadata> {
		const complete = (address: string) => (siteUrl ? new URL(address, siteUrl).href : address);
		const texts = { ...(await general(page)).general, ...(await custom(page)) };
		const show = async (reader: 'social' | 'x'): Promise<SiteCard> => {
			const { title, description, image: found } = await card(page, reader);
			const picture = found?.image;
			return {
				title,
				description: description || undefined,
				image: picture && {
					...picture,
					src: complete(picture.src),
				},
			};
		};
		const [icon] = assetUses(settings.favicon);
		const { visibility, canonical: found, isOwn, alternates } = await indexing(page, siteUrl);
		const isFurther = listPage !== undefined && isOwn;
		const canonical = found && isFurther ? `${found}?${PAGE_PARAM}=${listPage.number}` : found;
		return {
			title: listPage
				? `${texts.meta_title} — ${listPage.name} ${listPage.number}`
				: texts.meta_title,
			description: texts.meta_description || undefined,
			icon: icon && (await findIcon(project, icon.asset)),
			siteName: await siteName(page.locale),
			social: await show('social'),
			x: { ...(await show('x')), ...xSettings() },
			canonical: isAnswer ? undefined : canonical && complete(canonical),
			robots: robotsContent(isAnswer ? { ...visibility, index: false } : visibility),
			// Another language can have fewer pages.
			alternates: (listPage || isAnswer ? [] : alternates).map(({ locale, address }) => ({
				locale,
				href: complete(address),
			})),
			verification: isHome(page) ? (settings.verification ?? []) : [],
			schemas: (await structured(page, siteUrl)).schemas,
		};
	}
	return {
		metadata,
		structured,
		indexing,
		general,
		custom,
		card,
		image,
		xSettings,
		siteName,
		siteNameBehind,
		descriptionBehind,
	};
}

export async function findMetadata(
	project: Project,
	people: AccountSource,
	page: SeoSubject,
	siteUrl?: string,
	listPage?: ListPage,
	isAnswer?: boolean,
): Promise<SiteMetadata> {
	const { data } = await readSeo(project.root, readPublic);
	const metadata = await describePages(project, people, data).metadata(
		page,
		siteUrl,
		listPage,
		isAnswer,
	);
	// The last word: nothing that people set is asked.
	return isIndexingLocked() ? { ...metadata, robots: CLOSED, alternates: [] } : metadata;
}
