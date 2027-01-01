import { z } from 'zod';

/** An answer of 404 or 410 has no destination. */
export const redirectStatuses = [301, 302, 307, 308, 404, 410] as const;

export type RedirectStatus = (typeof redirectStatuses)[number];

const pageRefSchema = z.union([
	z.strictObject({ entry: z.string(), locale: z.string() }),
	z.strictObject({ term: z.string(), locale: z.string() }),
]);

/** An entry or a term in one locale. It keeps its redirects when its address changes. */
export type PageRef = z.infer<typeof pageRefSchema>;

const targetSchema = z.union([pageRefSchema, z.strictObject({ url: z.string() })]);

/** `url` is a path of this site or a full address. */
export type Target = z.infer<typeof targetSchema>;

const redirectSchema = z.strictObject({
	/**
	 * Public path with the prefix of the locale, or a full address on the domain that a language has or
	 * had for itself. No two redirects have the same one.
	 */
	from: z.string().regex(/^(\/|https?:\/\/)/),
	to: targetSchema.optional(),
	status: z.union(redirectStatuses.map((status) => z.literal(status))),
	/**
	 * `automatic`: the CMS made it when a page moved. `import`: it leads from the address that an
	 * imported entry had on the old site. Neither has been edited by anybody.
	 */
	source: z.enum(['manual', 'automatic', 'import']),
	disabled: z.literal(true).optional(),
	/** The page that left this address when it left the site. Its older addresses lead on from here. */
	of: pageRefSchema.optional(),
});

export type Redirect = z.infer<typeof redirectSchema>;

export const redirectsSchema = z.array(redirectSchema);
