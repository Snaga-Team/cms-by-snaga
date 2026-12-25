/** Schemas of the site itself, by their name in its settings. */
export const siteSchemaNames = ['organization', 'website'] as const;
export type SiteSchemaName = (typeof siteSchemaNames)[number];
export const isSiteSchema = (name: string): name is SiteSchemaName =>
	(siteSchemaNames as readonly string[]).includes(name);
