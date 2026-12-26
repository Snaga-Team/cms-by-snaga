import { join } from 'node:path';
import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import type { SnagaConfig } from '../../index.ts';
import { addressOn } from '../../sites.ts';
import { listFiles, readYamlCached } from './files.ts';

/** URL pattern such as `/journal/{slug}`. */
export const routeSchema = z.string().regex(/^(\/[a-z0-9-]+)*\/\{slug\}$/);

/**
 * SEO of all pages of a collection or a taxonomy. It is in the file of its owner, so it goes with it
 * and has nothing to do with the version of the settings of the site. Loose: a file of a newer
 * version keeps what this one does not know.
 */
export const seoDefaultsSchema = z.looseObject({
	/** `false`: pages have no fields for SEO. What is in them stays in the files and is not used. */
	fields: z.boolean().optional(),
	/** `false` closes all pages of the owner to search engines, or the links on them. */
	index: z.boolean().optional(),
	follow: z.boolean().optional(),
	/** Template by locale. */
	title: z.record(z.string(), z.string()).optional(),
	/** Handles of fields or `@paragraph`. The first one with a text describes the page. */
	description: z.array(z.string()).optional(),
	/** Handles of fields with pictures. The first one with a picture is for social networks. */
	images: z.array(z.string()).optional(),
	/** The same as in the settings of the site, for pages of this owner. */
	social_title: z.record(z.string(), z.string()).optional(),
	social_description: z.record(z.string(), z.string()).optional(),
	social_image: z.array(z.looseObject({ asset: z.string() })).optional(),
	x_title: z.record(z.string(), z.string()).optional(),
	x_description: z.record(z.string(), z.string()).optional(),
	x_image: z.array(z.looseObject({ asset: z.string() })).optional(),
	/** What its pages are for search engines: a type of schema.org, and a source for each property. */
	schema: z
		.object({ type: z.string(), map: z.record(z.string(), z.string()).optional() })
		.optional(),
});
export type SeoDefaults = z.infer<typeof seoDefaultsSchema>;

export const collectionSchema = z.strictObject({
	title: z.string().min(1),
	/** File name in `blueprints/collections/<collection>/`. */
	blueprint: z.string().regex(/^[a-z0-9_-]+$/),
	/**
	 * Collections without a route have no public pages. The collection `pages` needs none: the
	 * address of a page comes from the tree.
	 */
	route: routeSchema.optional(),
	/** Handle of the template of its pages. Without one the site has its own markup for them. */
	template: z
		.string()
		.regex(/^[a-z][a-z0-9_]*$/)
		.optional(),
	seo: seoDefaultsSchema.optional(),
});

/** As it appears in a request URL: the URL normalises encoding. */
export function toPath(text: string): string {
	const url = new URL('http://localhost');
	url.pathname = text;
	return url.pathname;
}

/** Undefined without a route, a slug or a site for the locale. */
export function routeAddress(
	sites: SnagaConfig['sites'],
	route: string | undefined,
	locale: string,
	slug: string | undefined,
): string | undefined {
	const site = sites.find((site) => site.locale === locale);
	if (!site || !route || !slug) return undefined;
	// A function, because `$&` in a replacement string is special.
	return addressOn(site, toPath(site.prefix + route.replace('{slug}', () => slug)));
}

export type Collection = z.infer<typeof collectionSchema> & { handle: string };

export async function listCollections(root: string): Promise<Collection[]> {
	const directory = join(root, 'collections');
	const collections: Collection[] = [];
	for (const file of await listFiles(directory)) {
		const handle = /^([a-z0-9_-]+)\.yaml$/.exec(file)?.[1];
		if (!handle) continue;
		const definition = await readYamlCached(join(directory, file), collectionSchema);
		if (!definition) continue;
		const collection = { ...definition.data, handle };
		collections.push(handle === PAGES ? { ...collection, route: '/{slug}' } : collection);
	}
	return collections;
}
