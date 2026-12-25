import type { JsonLd, JsonLdValue } from '../../json-ld.ts';
import type { PropertyKind, Schema } from '../../schema-config.ts';
import type { SchemaMap, SchemaProblem, SchemaSource } from './structured-data-types.ts';

interface BuiltSchema {
	/** Undefined when a required property has no value: search engines refuse such a schema. */
	value: JsonLd | undefined;
	/** Names of required properties without a value. */
	gaps: string[];
}
/** `read` gives the value of a source, or undefined when the page has none of that kind. */
export async function buildSchema(
	type: string,
	{ properties, nested }: Schema,
	map: SchemaMap,
	read: (source: string, kind: PropertyKind) => Promise<JsonLdValue | undefined>,
): Promise<BuiltSchema> {
	const plain: Record<string, JsonLdValue> = {};
	const groups = new Map<string, Record<string, JsonLdValue>>();
	const missing: string[] = [];
	for (const [path, { kind, required }] of Object.entries(properties)) {
		const source = Object.hasOwn(map, path) ? map[path] : undefined;
		const value = source ? await read(source, kind) : undefined;
		if (value === undefined) {
			if (required) missing.push(path);
			continue;
		}
		const [parent, child] = path.split('.') as [string, string?];
		if (child === undefined) plain[parent] = value;
		else {
			const group = groups.get(parent) ?? { '@type': nested[parent]! };
			group[child] = value;
			groups.set(parent, group);
			// Keeps the order of the properties.
			plain[parent] = group;
		}
	}
	// What is needed only next to others says nothing while the others are missing too.
	const gaps = missing.filter(
		(path) => properties[path]!.required === true || groups.has(path.split('.')[0]!),
	);
	for (const path of gaps) {
		if (properties[path]!.required === 'group') delete plain[path.split('.')[0]!];
	}
	const isBroken = gaps.some((path) => properties[path]!.required === true);
	return {
		value: isBroken ? undefined : { '@context': 'https://schema.org', '@type': type, ...plain },
		gaps,
	};
}

/** The way to the page from the home page. Undefined when nothing stands between them. */
export function buildBreadcrumbs(
	address: string,
	/** Address of the home page in the same locale. */
	home: string,
	titleAt: (address: string) => string | undefined,
	complete: (address: string) => string,
): JsonLd | undefined {
	const prefix = home === '/' ? '' : home;
	const parts = address.slice(prefix.length).split('/').filter(Boolean);
	const above = parts.slice(0, -1).map((_, at) => `${prefix}/${parts.slice(0, at + 1).join('/')}`);
	const found = (addresses: string[]) =>
		addresses.flatMap((one) => {
			const name = titleAt(one);
			return name ? [{ name, address: one }] : [];
		});
	const parents = found(above);
	if (parents.length === 0) return undefined;
	return {
		'@context': 'https://schema.org',
		'@type': 'BreadcrumbList',
		itemListElement: [...found([home]), ...parents, ...found([address])].map((one, at) => ({
			'@type': 'ListItem',
			position: at + 1,
			name: one.name,
			item: complete(one.address),
		})),
	};
}

/** Every value by its place, such as `Event · location.address`. */
export function flattenSchemas(schemas: readonly JsonLd[]): Map<string, string> {
	const found = new Map<string, string>();
	const add = (label: string, path: string[], value: JsonLdValue) => {
		if (typeof value !== 'object')
			return void found.set(`${label} · ${path.join('.')}`, `${value}`);
		for (const [name, one] of Object.entries(value)) {
			if (!name.startsWith('@')) add(label, [...path, name], one);
		}
	};
	for (const schema of schemas) add(schema['@type'], [], schema);
	return found;
}

const wanted: Record<PropertyKind, string> = {
	text: 'a text field',
	person: 'a field with a person',
	date: 'a date field',
	number: 'a number field',
	image: 'an image field',
	url: 'a field with a URL',
};
/** What keeps the schema from being used, whatever the page. In the order of the form. */
export function schemaProblems(
	{ properties }: Schema,
	map: SchemaMap,
	sources: readonly SchemaSource[],
): SchemaProblem[] {
	const groupsInUse = new Set(
		Object.keys(map)
			.filter((path) => path.includes('.') && map[path])
			.map((path) => path.split('.')[0]),
	);
	return Object.entries(properties).flatMap(([property, { label, kind, required }]) => {
		const source = map[property];
		if (source) {
			const isThere = sources.some(({ value, kinds }) => value === source && kinds.includes(kind));
			return isThere ? [] : [{ property, message: 'This source is gone. Choose another one' }];
		}
		const isNeeded = required === 'group' ? groupsInUse.has(property.split('.')[0]) : required;
		const message = `Connect ${wanted[kind]} to provide the ${label === 'URL' || label === 'SKU' ? label : label.toLowerCase()}`;
		return isNeeded ? [{ property, message }] : [];
	});
}
