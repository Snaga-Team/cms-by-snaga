import { join } from 'node:path';
import { stringify } from 'yaml';
import { z } from 'zod';
import { accentProblem } from '../../accent.ts';
import { assetIdPattern } from '../../asset-types.ts';
import { integrationsSchema } from '../../scripts.ts';
import { siteSchema, sitesSchema } from '../../sites.ts';
import { dateFormats, DEFAULT_DATES, isTimeZone, type DateSettings } from '../../dates.ts';
import { readYaml } from '../storage/files.ts';

export const nameSchema = z
	.string()
	.trim()
	.min(1, 'Project name is required')
	.max(60, 'Use up to 60 characters');
export const zoneSchema = z.string().refine(isTimeZone, 'Choose a time zone from the list');
export const formatSchema = z.enum(dateFormats, 'Choose a format from the list');
export const accentSchema = z.string().superRefine((color, context) => {
	const message = accentProblem(color);
	if (message) context.addIssue({ code: 'custom', message });
});
export const logoSchema = z
	.array(z.object({ asset: z.string().regex(assetIdPattern) }))
	.max(1, 'Choose one file');

/** Loose: a file of a newer version keeps what this one does not know. */
export const settingsSchema = z.looseObject({
	/** In the admin and in emails. The site has a name of its own, see SEO. */
	name: nameSchema.optional(),
	time_zone: zoneSchema.optional(),
	date_format: formatSchema.optional(),
	/** In the same form as in fields of entries, so uses of the file are found the same way. */
	logo: logoSchema.optional(),
	accent: accentSchema.optional(),
	/** All languages, the origin first. Without it those of `snaga.config.ts`. */
	sites: sitesSchema.optional(),
	/** Google Analytics and Tag Manager, by site. */
	integrations: integrationsSchema.optional(),
	/** Handles of the collections that visitors search. */
	search: z.looseObject({ collections: z.array(z.string()).optional() }).optional(),
	/** Deleted languages. Their files are kept until the time is over. */
	deleted_sites: z
		.array(siteSchema.extend({ deleted: z.iso.datetime(), by: z.string().optional() }))
		.optional(),
});
export type ProjectSettings = z.infer<typeof settingsSchema>;

/** One file for all tabs of Settings, so they are saved together or not at all. */
export const settingsPath = (root: string) => join(root, 'settings/project.yaml');

/** Without the file everything is as at the start. */
export async function readSettings(
	root: string,
	read: typeof readYaml = readYaml,
): Promise<{ data: ProjectSettings; version: string | undefined }> {
	const file = await read(settingsPath(root), settingsSchema);
	return { data: file?.data ?? {}, version: file?.version };
}

export function serializeSettings(data: ProjectSettings): string {
	const {
		name,
		time_zone,
		date_format,
		logo,
		accent,
		sites,
		integrations,
		search,
		deleted_sites,
		...rest
	} = data;
	const parts = {
		name,
		time_zone,
		date_format,
		...(logo?.length && { logo }),
		accent,
		sites,
		...(integrations?.length && { integrations }),
		...(search?.collections?.length && { search }),
		...(deleted_sites?.length && { deleted_sites }),
		...rest,
	};
	return stringify(parts, { lineWidth: 0 });
}

export const datesOf = ({ time_zone, date_format }: ProjectSettings): DateSettings => ({
	timeZone: time_zone ?? DEFAULT_DATES.timeZone,
	format: date_format ?? DEFAULT_DATES.format,
});
