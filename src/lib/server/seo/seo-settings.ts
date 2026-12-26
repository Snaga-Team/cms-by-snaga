import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseDocument, stringify } from 'yaml';
import { z } from 'zod';
import { assetIdPattern } from '../../asset-types.ts';
import { socialTexts } from '../../field-types.ts';
import { imagePreviews } from '../../indexing.ts';
import { placeCropSchema } from '../blueprints/blueprint-schema.ts';
import type { SeoDefaults } from '../storage/collections.ts';
import { readYaml } from '../storage/files.ts';
import type { StoredFile } from '../storage/files-types.ts';
import type { SeoOwner } from './seo-types.ts';
import { taxonomyPath } from '../taxonomies/taxonomies.ts';
import { BASES } from '../content/translations.ts';

/** Texts of the settings that every locale can have of its own. */
export const seoTexts = ['site_name', 'title', 'description', ...socialTexts] as const;
export type SeoText = (typeof seoTexts)[number];

/** How X shows a page. The first one is used until people choose. */
export const xCards = ['summary_large_image', 'summary'] as const;
export type XCard = (typeof xCards)[number];

/** One picture for social networks, in the same form as in fields of entries. */
export const socialImageSchema = z
	.array(z.object({ asset: z.string().regex(assetIdPattern), crop: placeCropSchema.optional() }))
	.max(1);

const texts = z.record(z.string(), z.string()).optional();
/** Loose: a file of a newer version keeps what this one does not know. */
export const settingsSchema = z.looseObject({
	/** Without one the site is called as in Globals, or as in the config. */
	site_name: texts,
	/** Templates such as `{title} — {site_name}`. */
	title: texts,
	description: texts,
	/** Pages without a description of their own get the one above. */
	description_fallback: z.boolean().optional(),
	/** In the same form as in fields of entries, so uses of the file are found the same way. */
	favicon: z
		.array(z.looseObject({ asset: z.string().regex(assetIdPattern) }))
		.max(1)
		.optional(),
	/** Templates for Open Graph. Without one the title and the description above are used. */
	social_title: texts,
	social_description: texts,
	/** For pages that have no picture, and whose collection has none. */
	social_image: socialImageSchema.optional(),
	/** The same for X where it differs from Open Graph. */
	x_title: texts,
	x_description: texts,
	x_image: socialImageSchema.optional(),
	x_card: z.enum(xCards).optional(),
	/** With `@`. */
	x_account: z.string().optional(),
	verification: z.array(z.strictObject({ name: z.string(), content: z.string() })).optional(),
	/** What is not here is allowed. Collections and entries can only close more. */
	index: z.boolean().optional(),
	follow: z.boolean().optional(),
	image_index: z.boolean().optional(),
	snippets: z.boolean().optional(),
	image_preview: z.enum(imagePreviews).optional(),
	/** `false`: pages do not name their translations. */
	hreflang: z.boolean().optional(),
	/** The locale of `x-default`, or `none`. Without it the origin. */
	default_locale: z.string().optional(),
	/** Locales that are not named. */
	hreflang_exclude: z.array(z.string()).optional(),
	sitemap: z.boolean().optional(),
	/** Collections and taxonomies that are not in it: `collections/blog`. */
	sitemap_exclude: z.array(z.string()).optional(),
	/** Rules that people add to `robots.txt`. */
	robots: z.string().optional(),
	/** Structured data of the site: a source for each property. Without a name there is none. */
	organization: z.record(z.string(), z.string()).optional(),
	website: z.record(z.string(), z.string()).optional(),
});
export type SeoSettings = z.infer<typeof settingsSchema>;

/** Until people write one for the origin. */
export const DEFAULT_TITLE = '{title} — {site_name}';

export const seoPath = (root: string) => join(root, 'seo/settings.yaml');

/** Without the file everything is as at the start. */
export async function readSeo(
	root: string,
	read: typeof readYaml = readYaml,
): Promise<Pick<StoredFile<SeoSettings>, 'data'> & { version: string | undefined }> {
	const file = await read(seoPath(root), settingsSchema);
	return { data: file?.data ?? {}, version: file?.version };
}

export function serializeSeo({ [BASES]: bases, ...data }: SeoSettings): string {
	const { site_name, title, description, description_fallback, favicon, verification, ...rest } =
		data;
	const parts = {
		site_name,
		title,
		description,
		...(description_fallback && { description_fallback }),
		...(favicon?.length && { favicon }),
		...(verification?.length && { verification }),
		...rest,
		...(bases ? { [BASES]: bases } : {}),
	};
	return stringify(parts, { lineWidth: 0 });
}

export const ownerPath = (root: string, { kind, handle }: SeoOwner) =>
	kind === 'taxonomies' ? taxonomyPath(root, handle) : join(root, 'collections', `${handle}.yaml`);

/** The file of the owner with other settings of SEO. The rest of it stays as people wrote it. */
export async function serializeOwner(
	root: string,
	owner: SeoOwner,
	next: SeoDefaults,
): Promise<string> {
	const document = parseDocument(await readFile(ownerPath(root, owner), 'utf8'));
	if (Object.keys(next).length > 0) document.set('seo', document.createNode(next));
	else document.delete('seo');
	return document.toString({ lineWidth: 0 });
}
