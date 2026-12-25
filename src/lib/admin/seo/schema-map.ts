import type { SchemaView } from '../../server/seo/schema-sources-types.ts';
import type { SchemaMap, SchemaSource } from '../../server/seo/structured-data-types.ts';

/** Of an error, as the server calls it: `schema.location/address`. */
export const schemaKey = (area: string, property: string) =>
	`${area}.${property.replaceAll('.', '/')}`;

/** Only what is connected. */
export const connected = (map: SchemaMap): SchemaMap =>
	Object.fromEntries(Object.entries(map).filter(([, source]) => source));

/** The first suggested source of each property that the collection has. */
export const suggestMap = (
	{ properties }: SchemaView,
	sources: readonly SchemaSource[],
): SchemaMap =>
	Object.fromEntries(
		properties.flatMap(({ name, kind, suggest }) => {
			const found = suggest.find((source) =>
				sources.some(({ value, kinds }) => value === source && kinds.includes(kind)),
			);
			return found ? [[name, found]] : [];
		}),
	);
