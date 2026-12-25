import { z } from 'zod';
import type { ComponentConfig } from './components.ts';
import { schemasSchema } from './schema-config.ts';
import { sitesSchema } from './sites.ts';
import { themeSchema } from './theme-config.ts';

export type { ComponentConfig, SlotConfig } from './components.ts';
export type { SchemaConfig } from './schema-config.ts';
export type { ThemeConfig } from './theme-config.ts';

const titleSchema = z.string().min(1);
const diskSchema = z.discriminatedUnion('driver', [
	z.strictObject({
		driver: z.literal('local'),
		title: titleSchema,
		/** A folder on the server, from the site folder. */
		path: z.string().min(1),
	}),
	z.strictObject({
		driver: z.literal('s3'),
		title: titleSchema,
		/** Of MinIO and others, such as `https://minio.example.com`. Amazon needs none. */
		endpoint: z.url({ protocol: /^https?$/ }).optional(),
		/** `us-east-1` when missing. */
		region: z.string().min(1).optional(),
		bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]+$/),
		/** A folder in the bucket. */
		prefix: z
			.string()
			.regex(/^[\w-]+(\/[\w-]+)*$/)
			.optional(),
	}),
]);
export type DiskConfig = z.infer<typeof diskSchema>;

const configSchema = z.object({
	name: z.string().min(1),
	/**
	 * The languages at the start: the first one is the origin, and others inherit its values. When
	 * people save Settings → Sites, the list in `settings/project.yaml` takes the place of this one.
	 */
	sites: sitesSchema,
	/**
	 * More places for files, by handle. The folder `assets` of the site is always there as `site`.
	 * Keys of S3 come from the environment only: `DISK_<HANDLE>_KEY` and `DISK_<HANDLE>_SECRET`.
	 */
	disks: z
		.record(z.string().regex(/^[a-z][a-z0-9_]*$/), diskSchema)
		.refine((disks) => !Object.hasOwn(disks, 'site'), 'The disk “site” is the folder of the site')
		.optional(),
	/**
	 * Components of the site for the Visual Editor, by handle, besides the built-in ones. The server
	 * reads them when it starts and stops at a mistake.
	 */
	components: z.record(z.string(), z.custom<ComponentConfig>()).optional(),
	/** Variables of the design and what people may write besides them, see `ThemeConfig`. */
	theme: themeSchema.optional(),
	/**
	 * Name of what asks visitors for consent, such as `Cookiebot`, once the site passes its answer to
	 * `setConsent` from `@snaga/cms/site`. Without it Settings warns that scripts are blocked.
	 */
	consent: z.string().min(1).optional(),
	/**
	 * More kinds of structured data for collections, by type of schema.org: `Recipe`. People connect
	 * their properties to fields in the section SEO.
	 */
	schemas: schemasSchema.optional(),
});

export type SnagaConfig = z.infer<typeof configSchema>;

export function defineConfig(config: z.input<typeof configSchema>): SnagaConfig {
	return configSchema.parse(config);
}
