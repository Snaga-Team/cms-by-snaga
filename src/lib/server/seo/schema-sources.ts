import { findSchema, schemasOf, siteSchemas, type Schema } from '../../schema-config.ts';
import type { SiteSchemaName } from '../../schema-names.ts';
import { canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { FieldError } from '../../field-types.ts';
import { listCollections, type SeoDefaults } from '../storage/collections.ts';
import type { Project } from '../content/entry-types.ts';
import { GLOBAL_SETS, listSets } from '../globals/globals.ts';
import { pageSources, sourcesOf } from './seo-variables.ts';
import type { SeoOwner } from './seo-types.ts';
import { schemaProblems } from './structured-data.ts';
import type { SchemaMap, SchemaProblem, SchemaSource } from './structured-data-types.ts';
import type { SchemaView } from './schema-sources-types.ts';

const show = (type: string, { properties }: Schema): SchemaView => ({
	type,
	properties: Object.entries(properties).map(([name, { label, kind, suggest, required }]) => ({
		name,
		label,
		kind,
		suggest,
		isRequired: required === true,
	})),
});
export const listSchemas = ({ config }: Project): SchemaView[] =>
	Object.entries(schemasOf(config)).map(([type, schema]) => show(type, schema));
export const showSiteSchema = (name: SiteSchemaName): SchemaView =>
	show(siteSchemas[name].type, siteSchemas[name]);

/**
 * What properties can be connected to: of the site without `owner`, or of pages of a collection.
 * Without `access` also those that a person may not see.
 */
async function listSchemaSources(
	{ root }: Project,
	owner?: SeoOwner,
	access?: Access,
): Promise<SchemaSource[]> {
	const found: SchemaSource[] = [];
	if (owner) {
		const collection = (await listCollections(root)).find(({ handle }) => handle === owner.handle);
		if (owner.kind !== 'collections' || !collection) return [];
		for (const field of (await readBlueprint(root, collection)).fields) {
			for (const { name, label, kinds } of sourcesOf(field)) {
				found.push({ value: name, label: label.replaceAll(' → ', ' / '), kinds });
			}
		}
		found.push(
			{ value: pageSources.description, label: 'Page description', kinds: ['text'] },
			{ value: pageSources.image, label: 'Social image', kinds: ['image'] },
			{ value: pageSources.modified, label: 'Updated at', kinds: ['date'] },
			{ value: pageSources.url, label: 'Page URL', kinds: ['url'] },
		);
	}
	found.push(
		{ value: 'site_name', label: 'SEO / Site name', kinds: ['text'] },
		{ value: pageSources.site, label: 'Site URL', kinds: ['url'] },
	);
	if (access && !canSection(access, 'globals', 'view')) return found;
	for (const { handle, title } of await listSets(root, GLOBAL_SETS)) {
		for (const field of (await GLOBAL_SETS.readBlueprint(root, handle, [])).fields) {
			// As in templates: relations of Globals are not followed.
			if (['taxonomy', 'entries', 'users'].includes(field.type)) continue;
			for (const { name, label, kinds } of sourcesOf(field)) {
				const value = `globals.${handle}.${name}`;
				found.push({ value, label: `Globals / ${title} / ${label}`, kinds });
			}
		}
	}
	return found;
}
/** For the form: those of the person, and the ones that are in use but closed to them. */
export async function showSchemaSources(
	project: Project,
	access: Access,
	maps: readonly (SchemaMap | undefined)[],
	owner?: SeoOwner,
): Promise<SchemaSource[]> {
	const mine = await listSchemaSources(project, owner, access);
	const used = maps.flatMap((map) => Object.values(map ?? {}));
	const closed = (await listSchemaSources(project, owner)).filter(
		({ value }) => used.includes(value) && !mine.some((one) => one.value === value),
	);
	return [...mine, ...closed.map((one) => ({ ...one, label: 'Closed to your role' }))];
}

/** In an error `/` stands for the dot of a nested property: the dot separates parts of a handle. */
const handleOf = (area: string, property: string) => `${area}.${property.replaceAll('.', '/')}`;

/** The map as it is stored. Mistakes go to `errors`. */
export async function checkMap(
	project: Project,
	access: Access,
	area: string,
	schema: Schema,
	map: SchemaMap,
	former: SchemaMap | undefined,
	errors: FieldError[],
	owner?: SeoOwner,
): Promise<SchemaMap> {
	const sources = await showSchemaSources(project, access, [former], owner);
	for (const { property, message } of schemaProblems(schema, map, sources)) {
		errors.push({ handle: handleOf(area, property), message });
	}
	return Object.fromEntries(
		Object.keys(schema.properties).flatMap((name) => (map[name] ? [[name, map[name]]] : [])),
	);
}

const GONE = 'This schema is gone. Choose another one';
/** The schema of a collection, checked. Undefined for none. */
export async function checkSchema(
	project: Project,
	access: Access,
	owner: SeoOwner,
	next: { type: string; map: SchemaMap },
	former: SeoDefaults['schema'],
	errors: FieldError[],
): Promise<SeoDefaults['schema']> {
	if (!next.type) return undefined;
	const schema = findSchema(project.config, next.type);
	if (!schema || owner.kind !== 'collections') {
		errors.push({ handle: 'schema.type', message: GONE });
		return undefined;
	}
	const { type } = next;
	return {
		type,
		map: await checkMap(project, access, 'schema', schema, next.map, former?.map, errors, owner),
	};
}

/** What is wrong with the stored schema: a field or the schema itself can be gone by now. */
export async function findSchemaProblems(
	project: Project,
	owner: SeoOwner,
	{ schema: stored }: SeoDefaults,
): Promise<SchemaProblem[]> {
	if (!stored) return [];
	const schema = findSchema(project.config, stored.type);
	if (!schema) return [{ property: 'type', message: GONE }];
	const sources = await listSchemaSources(project, owner);
	return schemaProblems(schema, stored.map ?? {}, sources).map((one) => ({
		...one,
		property: one.property.replaceAll('.', '/'),
	}));
}
