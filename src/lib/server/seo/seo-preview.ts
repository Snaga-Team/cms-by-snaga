import { PAGES } from '../../admin-path.ts';
import type { JsonLd } from '../../json-ld.ts';
import type { Access, AccountSource } from '../access/access-types.ts';
import { toRow } from '../assets/asset-answers.ts';
import type { SeoDefaults } from '../storage/collections.ts';
import { HOME } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { listSeoPages, type PageTexts } from './seo-changes.ts';
import type { SeoSettings } from './seo-settings.ts';
import type { XCard } from './seo-options.ts';
import { describePages, type SchemaGap } from './seo.ts';
import type { SeoSubject } from './seo-owners.ts';
import type { SeoOwner } from './seo-types.ts';
import type { PictureView } from './seo-preview-types.ts';

interface CardView {
	title: string;
	description: string;
	image: PictureView | undefined;
}
/** Open Graph and X. */
export interface CardsView {
	social: CardView;
	x: CardView;
}
type Describer = ReturnType<typeof describePages>;
export async function showPicture(
	found: ReturnType<Describer['image']>,
): Promise<PictureView | undefined> {
	const picture = await found;
	if (!picture) return undefined;
	const { file, use, source } = picture;
	return { file: toRow(file), ...(use.crop && { crop: use.crop }), source };
}
async function showCards(described: Describer, subject: SeoSubject, hasOwn: boolean) {
	const show = async (reader: 'social' | 'x'): Promise<CardView> => {
		const { image: _, ...texts } = await described.card(subject, reader, hasOwn);
		return { ...texts, image: await showPicture(described.image(subject, reader, hasOwn)) };
	};
	return { social: await show('social'), x: await show('x') } satisfies CardsView;
}

/** `POST seo/…/preview`: how a search engine can show the page. */
export interface SeoPreview {
	siteName: string;
	/** Undefined for the sample: there is no page yet. */
	address: string | undefined;
	pageTitle: string;
	/** What the page has itself goes before the settings. */
	custom: Partial<PageTexts>;
	general: PageTexts;
	cards: CardsView;
	/** Without what the page says itself. */
	generalCards: CardsView;
	card: XCard;
	/** The same as on the site. */
	schemas: JsonLd[];
	gaps: SchemaGap[];
}

const SAMPLE = 'Sample page';
/** Without a page there is still something to look at. */
const sampleOf = (locale: string, owner: SeoOwner | undefined): SeoSubject =>
	owner?.kind === 'collections'
		? { collection: owner.handle, key: '', locale, data: { title: SAMPLE }, inherited: [] }
		: { taxonomy: owner?.handle ?? '', title: SAMPLE, texts: {}, locale };

/** Only it has the data of the site itself. */
const isHome = ({ subject }: { subject: SeoSubject }) =>
	!('taxonomy' in subject) && subject.collection === PAGES && subject.data.slug === HOME;

/** With settings that nobody has saved yet. Undefined for a page that the person may not see. */
export async function showPreview(
	project: Project,
	people: AccountSource,
	access: Access,
	{ address, locale }: { address?: string | undefined; locale: string },
	settings: SeoSettings,
	siteUrl: string,
	edited?: { owner: SeoOwner; defaults: SeoDefaults },
): Promise<SeoPreview | undefined> {
	const owner = edited?.owner;
	const pages = (await listSeoPages(project, access, owner)).filter(({ mayView }) => mayView);
	const page =
		address === undefined
			? pages
					.toSorted((a, b) => Number(isHome(b)) - Number(isHome(a)))
					.find(({ subject }) => subject.locale === locale)
			: pages.find((one) => one.address === address);
	if (address !== undefined && !page) return undefined;
	const subject = page?.subject ?? sampleOf(locale, owner);
	const described = describePages(project, people, settings, edited);
	const { meta_title, meta_description } = (await described.general(subject)).general;
	const own = await described.custom(subject);
	return {
		siteName: await described.siteName(subject.locale),
		address: page?.address,
		pageTitle: page?.title ?? SAMPLE,
		custom: {
			...(own.meta_title && { title: own.meta_title }),
			...(own.meta_description && { description: own.meta_description }),
		},
		general: { title: meta_title, description: meta_description },
		cards: await showCards(described, subject, true),
		generalCards: await showCards(described, subject, false),
		card: described.xSettings().card,
		...(page ? await described.structured(subject, siteUrl) : { schemas: [], gaps: [] }),
	};
}
