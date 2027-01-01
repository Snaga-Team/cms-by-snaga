import { assetUses, type AssetUse } from '../../asset-types.ts';
import { statesOf } from '../../conditions.ts';
import type { Project } from '../content/entry-types.ts';
import { findSocialImage } from '../assets/public-assets.ts';
import type { SeoLookups } from './seo-lookups.ts';
import type { SeoSubject } from './seo-owners.ts';
import type { SeoSettings } from './seo-settings.ts';
import type { XCard } from './seo-options.ts';
import { textFor, type SeoTexts } from './seo-texts.ts';
import type { SeoSource } from './seo-types.ts';

export type SeoCards = ReturnType<typeof createCards>;

/** What social networks show next to a link. */
export function createCards(
	project: Project,
	settings: SeoSettings,
	{ blueprintOf, defaultsOf }: SeoLookups,
	{ general, custom }: SeoTexts,
) {
	const pictures = new Map<string, ReturnType<typeof findSocialImage>>();
	/** The page itself, then the fields and the picture of its collection, then the site. */
	async function image(page: SeoSubject, reader: 'social' | 'x', hasOwn = true) {
		const names =
			reader === 'x' ? (['x_image', 'social_image'] as const) : (['social_image'] as const);
		const owned = await defaultsOf(page);
		const list: { use: AssetUse; source: 'page' | SeoSource }[] = [];
		const add = (source: 'page' | SeoSource, value: unknown) => {
			for (const use of assetUses(value)) list.push({ use, source });
		};
		if (!('taxonomy' in page)) {
			if (hasOwn && owned.fields !== false) for (const name of names) add('page', page.data[name]);
			const blueprint = owned.images?.length ? await blueprintOf(page.collection) : undefined;
			const states = blueprint && statesOf(blueprint, page.data);
			for (const handle of owned.images ?? []) {
				const field = blueprint?.fields.find((one) => one.handle === handle);
				if (field?.type !== 'assets' || states?.get(handle)?.hidden) continue;
				// A part that was cut for another place is not for this one.
				add(
					'owner',
					assetUses(page.data[handle]).map(({ crop: _, ...use }) => use),
				);
			}
		}
		for (const name of names) add('owner', owned[name]);
		for (const name of names) add('site', settings[name]);
		const uses = list.map(({ use }) => use);
		const key = JSON.stringify([page.locale, uses]);
		const known = pictures.get(key) ?? findSocialImage(project, uses, page.locale);
		pictures.set(key, known);
		const found = await known;
		if (!found) return undefined;
		const same = JSON.stringify(found.use);
		return { ...found, source: list.find(({ use }) => JSON.stringify(use) === same)!.source };
	}
	/** Everything that a social network shows. `hasOwn: false` leaves out what the page says itself. */
	async function card(page: SeoSubject, reader: 'social' | 'x', hasOwn = true) {
		const { general: texts } = await general(page);
		const own = hasOwn ? await custom(page) : {};
		const get = (part: 'title' | 'description') => {
			const handle = `${reader}_${part}` as const;
			return textFor(handle, (one) => own[one]) || texts[handle];
		};
		return {
			title: get('title'),
			description: get('description'),
			image: await image(page, reader, hasOwn),
		};
	}
	const xSettings = (): { card: XCard; account: string | undefined } => ({
		card: settings.x_card ?? 'summary_large_image',
		account: settings.x_account,
	});

	return { image, card, xSettings };
}
