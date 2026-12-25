import type { PropertyKind } from '../../schema-config.ts';

/** Sources by property: `{ headline: 'title' }`. */
export type SchemaMap = Record<string, string>;

/** A source of a property. Its name is as in templates, or starts with `@` for facts of the page. */
export interface SchemaSource {
	value: string;
	label: string;
	kinds: PropertyKind[];
}

export interface SchemaProblem {
	property: string;
	message: string;
}
