import type { Schema } from '../../schema-config.ts';

/** What the form shows of a schema. */
export interface SchemaView {
	type: string;
	properties: (Pick<Schema['properties'][string], 'label' | 'kind' | 'suggest'> & {
		name: string;
		isRequired: boolean;
	})[];
}
