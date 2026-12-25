import { z } from 'zod';
import type { SiteSchemaName } from './schema-names.ts';

/** What a property takes. It decides which fields can be connected to it. */
const propertyKinds = ['text', 'person', 'date', 'number', 'image', 'url'] as const;
export type PropertyKind = (typeof propertyKinds)[number];

const propertySchema = z.strictObject({
	label: z.string().min(1),
	kind: z.enum(propertyKinds),
	/**
	 * `true`: without it there is no schema. `group`: it is needed as soon as another property of the
	 * same nested object is there, as a price needs its currency.
	 */
	required: z.union([z.boolean(), z.literal('group')]).default(false),
	/** Fields to connect at the start. The first one that the collection has is taken. */
	suggest: z.array(z.string()).default([]),
});
const schemaSchema = z
	.strictObject({
		/** By name in schema.org. `location.address` is a property of a nested object. */
		properties: z.record(z.string().regex(/^[a-z][A-Za-z]*(\.[a-z][A-Za-z]*)?$/), propertySchema),
		/** Types of the nested objects: `{ location: 'Place' }`. */
		nested: z.record(z.string(), z.string().regex(/^[A-Z][A-Za-z]*$/)).default({}),
	})
	.refine(
		({ properties, nested }) =>
			Object.keys(properties).every((path) => {
				const [parent, child] = path.split('.');
				return child === undefined || Object.hasOwn(nested, parent!);
			}),
		'Give the type of every nested object in `nested`',
	)
	.refine(
		({ properties, nested }) =>
			Object.keys(nested).every((name) => !Object.hasOwn(properties, name)),
		'A property cannot have a value of its own and nested ones',
	);
/** A type of schema.org with the properties that people can connect to fields. */
export type SchemaConfig = z.input<typeof schemaSchema>;
export type Schema = z.infer<typeof schemaSchema>;

const define = (config: SchemaConfig): Schema => schemaSchema.parse(config);
type Property = SchemaConfig['properties'][string];
const name: Property = { label: 'Name', kind: 'text', required: true, suggest: ['title'] };
const description: Property = {
	label: 'Description',
	kind: 'text',
	suggest: ['@description'],
};
const image: Property = { label: 'Image', kind: 'image', suggest: ['@image'] };

/** Those that a collection can have without any code. */
const builtInSchemas: Record<string, Schema> = {
	Article: define({
		properties: {
			headline: { ...name, label: 'Headline' },
			description,
			image,
			author: {
				label: 'Author',
				kind: 'person',
				suggest: ['author.name', 'author.title', 'author'],
			},
			datePublished: {
				label: 'Date published',
				kind: 'date',
				suggest: ['published_at', 'publish_date', 'date'],
			},
			dateModified: { label: 'Date modified', kind: 'date', suggest: ['@modified'] },
		},
	}),
	Product: define({
		properties: {
			name,
			description,
			image,
			sku: { label: 'SKU', kind: 'text', suggest: ['sku'] },
			'brand.name': { label: 'Brand', kind: 'text', suggest: ['brand', 'brand.title'] },
			'offers.price': { label: 'Price', kind: 'number', required: 'group', suggest: ['price'] },
			'offers.priceCurrency': {
				label: 'Currency',
				kind: 'text',
				required: 'group',
				suggest: ['currency'],
			},
		},
		nested: { brand: 'Brand', offers: 'Offer' },
	}),
	Person: define({
		properties: {
			name,
			jobTitle: { label: 'Job title', kind: 'text', suggest: ['job_title', 'position', 'role'] },
			description,
			image,
		},
	}),
	Event: define({
		properties: {
			name,
			startDate: {
				label: 'Start date',
				kind: 'date',
				required: true,
				suggest: ['start_date', 'starts_at', 'date'],
			},
			endDate: { label: 'End date', kind: 'date', suggest: ['end_date', 'ends_at'] },
			'location.name': { label: 'Venue', kind: 'text', suggest: ['venue', 'venue.title'] },
			'location.address': {
				label: 'Address',
				kind: 'text',
				required: true,
				suggest: ['address', 'location'],
			},
			description,
			image,
		},
		nested: { location: 'Place' },
	}),
};

/** Those of the site itself. */
const siteName = { ...name, suggest: [] };
export const siteSchemas: Record<SiteSchemaName, Schema & { type: string }> = {
	organization: {
		type: 'Organization',
		...define({
			properties: {
				name: siteName,
				logo: { label: 'Logo', kind: 'image' },
				url: { label: 'URL', kind: 'url' },
			},
		}),
	},
	website: {
		type: 'WebSite',
		...define({
			properties: { name: siteName, url: { label: 'URL', kind: 'url', required: true } },
		}),
	},
};

const taken = [
	...Object.keys(builtInSchemas),
	...Object.values(siteSchemas).map(({ type }) => type),
	'BreadcrumbList',
];
/** `schemas` in `snaga.config.ts`, by type of schema.org. */
export const schemasSchema = z
	.record(z.string().regex(/^[A-Z][A-Za-z]*$/), schemaSchema)
	.refine(
		(schemas) => taken.every((type) => !Object.hasOwn(schemas, type)),
		`These schemas are built in: ${taken.join(', ')}`,
	);

type Schemas = Readonly<Record<string, Schema>>;
export const schemasOf = ({ schemas }: { schemas?: Schemas | undefined }): Schemas => ({
	...builtInSchemas,
	...schemas,
});
/** Undefined also for one that the developer has removed. */
export function findSchema(config: { schemas?: Schemas | undefined }, type: string | undefined) {
	const all = schemasOf(config);
	return type !== undefined && Object.hasOwn(all, type) ? all[type] : undefined;
}
