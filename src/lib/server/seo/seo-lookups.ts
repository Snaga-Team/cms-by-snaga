import { PAGES } from '../../admin-path.ts';
import { homeOf as siteHome } from '../../sites.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { type Blueprint } from '../blueprints/blueprint-schema.ts';
import { listCollections, type Collection, type SeoDefaults } from '../storage/collections.ts';
import { HOME } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { readYamlCached } from '../storage/files.ts';
import { isSameOwner, ownerOf, type SeoSubject } from './seo-owners.ts';
import type { SeoOwner } from './seo-types.ts';
import type { SeoSettings } from './seo-settings.ts';
import { readSiteIndex, type SiteIndex } from './site-index.ts';
import { readTaxonomy } from '../taxonomies/taxonomies.ts';

export type SeoLookups = ReturnType<typeof createLookups>;

/** What the parts of `describePages` read, once for all pages. */
export function createLookups(
	project: Project,
	settings: SeoSettings,
	edited?: { owner: SeoOwner; defaults: SeoDefaults },
) {
	const { root, config } = project;
	const blueprints = new Map<string, Promise<Blueprint | undefined>>();
	const defaults = new Map<string, Promise<SeoDefaults>>();
	let collections: Promise<Collection[]> | undefined;

	const findCollection = async (handle: string) =>
		(await (collections ??= listCollections(root))).find((one) => one.handle === handle);
	function blueprintOf(handle: string) {
		const read = async () => {
			const collection = await findCollection(handle);
			return collection && readBlueprint(root, collection);
		};
		const known = blueprints.get(handle) ?? read();
		blueprints.set(handle, known);
		return known;
	}
	function defaultsOf(page: SeoSubject): Promise<SeoDefaults> {
		const owner = ownerOf(page);
		const { kind, handle } = owner;
		const read = async () => {
			if (edited && isSameOwner(edited.owner, owner)) return edited.defaults;
			const found = await (kind === 'taxonomies'
				? readTaxonomy(root, handle, readYamlCached)
				: findCollection(handle));
			return found?.seo ?? {};
		};
		const key = `${kind}/${handle}`;
		const known = defaults.get(key) ?? read();
		defaults.set(key, known);
		return known;
	}

	let index: Promise<SiteIndex> | undefined;
	const openIndex = (siteUrl?: string) =>
		(index ??= readSiteIndex(project, settings, siteUrl, edited));
	const homeOf = (locale: string) =>
		siteHome(
			config.sites.find((site) => site.locale === locale) ?? { ...config.sites[0]!, prefix: '' },
		);
	const isHome = (page: SeoSubject) =>
		!('taxonomy' in page) && page.collection === PAGES && page.data.slug === HOME;

	return { blueprintOf, defaultsOf, openIndex, homeOf, isHome };
}
