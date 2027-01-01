import { statesOf } from '../../conditions.ts';
import { followedFrom, seoHandles, socialTexts } from '../../field-types.ts';
import { elementsIn, isComposition, type CompositionNode } from '../../composition.ts';
import { entryIds, userIds } from '../../relations.ts';
import { firstParagraph } from '../../rich-text.ts';
import { textIn } from '../../taxonomy.ts';
import type { AccountSource } from '../access/access-types.ts';
import type { LiveEntry } from '../content/live-entries.ts';
import type { Project } from '../content/entry-types.ts';
import { findGlobal, GLOBAL_SETS } from '../globals/globals.ts';
import { findEntriesIn } from '../content/public-relations.ts';
import { findTermsIn } from '../taxonomies/public-terms.ts';
import type { SeoLookups } from './seo-lookups.ts';
import type { SeoSubject } from './seo-owners.ts';
import { DEFAULT_TITLE, type SeoSettings } from './seo-settings.ts';
import type { SeoText } from './seo-options.ts';
import { fill, LOOSE_ENDS, oneLine, plainText, variablesOf } from './seo-variables.ts';
import type { GeneralSeo, GeneralTexts, TextHandle } from './seo-types.ts';

/** The set of Globals with facts about the site itself: `name` and `description`. */
const SITE_SET = 'site';

/** The source of a description that is no field: the first paragraph of the page. */
export const PARAGRAPH = '@paragraph';
/** Search engines cut it much earlier. A whole article is no description. */
const LONGEST = 300;
function shorten(text: string): string {
	const line = oneLine(text);
	if (line.length <= LONGEST) return line;
	const start = line.slice(0, LONGEST);
	return `${start.slice(0, Math.max(start.lastIndexOf(' '), 0) || LONGEST).replace(LOOSE_ENDS, '')}…`;
}

/** Of one element. A value that comes from elsewhere is not here. */
function paragraphsIn({ component, props = {}, bind = {} }: CompositionNode): string[] {
	return Object.entries(props).flatMap(([name, value]) => {
		if (Object.hasOwn(bind, name)) return [];
		const isPlain = component === 'paragraph' && name === 'text' && typeof value === 'string';
		return [isPlain ? value : firstParagraph(value)];
	});
}

const textHandles = [...seoHandles, ...socialTexts] as const;

/** On one level, which goes before the reader: see `followedFrom`. */
export const textFor = (
	handle: TextHandle,
	get: (handle: TextHandle) => string | undefined,
): string =>
	followedFrom(handle)
		.map((one) => get(one as TextHandle))
		.find(Boolean) ?? '';

export type SeoTexts = ReturnType<typeof createTexts>;

/** The titles and descriptions of pages, of every level. */
export function createTexts(
	project: Project,
	people: AccountSource,
	settings: SeoSettings,
	{ blueprintOf, defaultsOf }: SeoLookups,
) {
	const { root, config } = project;
	const origin = config.sites[0]!.locale;
	const names = new Map<string, Promise<string>>();

	const own = (text: SeoText, locale: string) => textIn(settings[text], locale, origin);
	async function fromGlobals(set: string, handle: string, locale: string): Promise<string> {
		const field = (await GLOBAL_SETS.readBlueprint(root, set, [])).fields.find(
			(one) => one.handle === handle,
		);
		if (!field || !variablesOf(field).some(({ name }) => name === handle)) return '';
		return plainText(field, (await findGlobal(project, set, locale))?.data[handle]);
	}
	/** Without the text of the settings themselves. */
	const siteNameBehind = async (locale: string) =>
		oneLine(await fromGlobals(SITE_SET, 'name', locale)) || config.name;
	const descriptionBehind = async (locale: string) =>
		oneLine(await fromGlobals(SITE_SET, 'description', locale));
	const siteName = (locale: string) => {
		const known =
			names.get(locale) ?? (async () => own('site_name', locale) || siteNameBehind(locale))();
		names.set(locale, known);
		return known;
	};

	async function fromEntry(entry: LiveEntry, name: string): Promise<string> {
		const { collection: handle, data } = entry;
		const blueprint = await blueprintOf(handle);
		const field = blueprint?.fields.find((one) =>
			variablesOf(one).some((variable) => variable.name === name),
		);
		if (!blueprint || !field || statesOf(blueprint, data).get(field.handle)?.hidden) return '';
		const value = data[field.handle];
		if (field.type === 'taxonomy') {
			return (await findTermsIn(project, entry, field.handle))[0]?.title ?? '';
		}
		if (field.type === 'entries') {
			if (entryIds(value).length === 0) return '';
			const [found] = await findEntriesIn(project, entry, field.handle);
			return found ? found.data.title || found.key : '';
		}
		if (field.type === 'users') return people.account(userIds(value)[0] ?? '')?.name ?? '';
		return plainText(field, value);
	}
	const titleOf = (page: SeoSubject) =>
		'taxonomy' in page ? page.title : page.data.title || page.key;

	async function valueOf(page: SeoSubject, name: string): Promise<string> {
		if (name === 'site_name') return siteName(page.locale);
		if (name === 'locale') return page.locale;
		if (name === 'title') return titleOf(page);
		const [area, set, field, ...rest] = name.split('.');
		if (area === 'globals' && set && field && rest.length === 0) {
			return fromGlobals(set, field, page.locale);
		}
		if (!('taxonomy' in page)) return fromEntry(page, name);
		const isOwn = (seoHandles as readonly string[]).includes(name);
		return !isOwn && Object.hasOwn(page.texts, name) ? page.texts[name]! : '';
	}

	/** Terms have only plain fields. */
	async function paragraphOf(page: SeoSubject): Promise<string> {
		if ('taxonomy' in page) return '';
		const blueprint = await blueprintOf(page.collection);
		if (!blueprint) return '';
		const states = statesOf(blueprint, page.data);
		for (const field of blueprint.fields) {
			const value = page.data[field.handle];
			if (states.get(field.handle)?.hidden) continue;
			const texts =
				field.type === 'visual_editor' && isComposition(value)
					? elementsIn(value).flatMap(({ node }) => paragraphsIn(node))
					: [firstParagraph(value)];
			const found = texts.find((text) => text.trim());
			if (found) return found;
		}
		return '';
	}
	async function describe(page: SeoSubject, sources: readonly string[] = []): Promise<string> {
		for (const source of sources) {
			const text = await (source === PARAGRAPH ? paragraphOf(page) : valueOf(page, source));
			if (text.trim()) return shorten(text);
		}
		return '';
	}

	async function general(page: SeoSubject): Promise<GeneralSeo> {
		const { locale } = page;
		const get = (name: string) => valueOf(page, name);
		const owned = await defaultsOf(page);
		const levels = { owner: new Map<TextHandle, string>(), site: new Map<TextHandle, string>() };
		const title = await fill(textIn(owned.title, locale, origin), get);
		const described = await describe(page, owned.description);
		const description = settings.description_fallback
			? own('description', locale) || (await descriptionBehind(locale))
			: '';
		// A text of Globals is no template.
		const common = own('description', locale) ? await fill(description, get) : oneLine(description);
		levels.owner.set('meta_title', title).set('meta_description', described);
		levels.site
			.set(
				'meta_title',
				(await fill(own('title', locale) || DEFAULT_TITLE, get)) || oneLine(titleOf(page)),
			)
			.set('meta_description', common);
		for (const name of socialTexts) {
			levels.owner.set(name, await fill(textIn(owned[name], locale, origin), get));
			levels.site.set(name, await fill(own(name, locale), get));
		}
		const found = textHandles.map((handle) => {
			for (const source of ['owner', 'site'] as const) {
				const text = textFor(handle, (one) => levels[source].get(one));
				if (text) return { handle, text, source };
			}
			return { handle, text: '', source: 'site' as const };
		});
		return {
			general: Object.fromEntries(found.map(({ handle, text }) => [handle, text])) as GeneralTexts,
			sources: Object.fromEntries(
				found.map(({ handle, source }) => [handle, source]),
			) as GeneralSeo['sources'],
		};
	}
	/**
	 * Texts that the page has itself, in its own locale or in the origin one. Without the fields nobody
	 * could see or correct them, so then they do not count.
	 */
	async function custom(page: SeoSubject): Promise<Partial<GeneralTexts>> {
		if ((await defaultsOf(page)).fields === false) return {};
		const isTerm = 'taxonomy' in page;
		const values = isTerm ? page.texts : page.data;
		return Object.fromEntries(
			(isTerm ? seoHandles : textHandles).flatMap((handle) => {
				const value = Object.hasOwn(values, handle) ? values[handle] : undefined;
				const text = typeof value === 'string' ? oneLine(value) : '';
				return text ? [[handle, text]] : [];
			}),
		);
	}

	return { valueOf, titleOf, general, custom, siteName, siteNameBehind, descriptionBehind };
}
