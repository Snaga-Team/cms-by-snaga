import { assetUses } from '../../asset-types.ts';
import { statesOf } from '../../conditions.ts';
import type { JsonLd, JsonLdValue } from '../../json-ld.ts';
import { findSchema, siteSchemas, type PropertyKind } from '../../schema-config.ts';
import { siteSchemaNames } from '../../schema-names.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { LiveValues } from '../content/live-entries.ts';
import type { Project } from '../content/entry-files.ts';
import { findGlobal, GLOBAL_SETS } from '../globals/globals.ts';
import { addressOfFile } from '../assets/public-assets.ts';
import { findLink } from '../content/public-relations.ts';
import type { SeoCards } from './seo-cards.ts';
import type { SeoLookups } from './seo-lookups.ts';
import type { SeoSubject } from './seo-owners.ts';
import type { SeoSettings } from './seo-settings.ts';
import type { SeoTexts } from './seo-texts.ts';
import { oneLine, pageSources, sourcesOf } from './seo-variables.ts';
import type { SchemaGap } from './seo.ts';
import type { SchemaMap } from './structured-data-types.ts';
import { buildBreadcrumbs, buildSchema } from './structured-data.ts';

/** The JSON-LD of pages. */
export function createStructured(
	project: Project,
	settings: SeoSettings,
	{ blueprintOf, defaultsOf, openIndex, homeOf, isHome }: SeoLookups,
	{ valueOf, general, custom, siteName }: SeoTexts,
	{ image }: SeoCards,
) {
	const { root, config } = project;

	/** The field behind a name, with the values that it is in. Undefined for one that the page hides. */
	async function fieldFor(page: SeoSubject, name: string, kind: PropertyKind) {
		const gives = (prefix: string) => (field: Field) =>
			sourcesOf(field).some((one) => prefix + one.name === name && one.kinds.includes(kind));
		const [area, set] = name.split('.');
		if (area === 'globals') {
			if (!set) return undefined;
			const values = await findGlobal(project, set, page.locale);
			if (!values) return undefined;
			const { fields } = await GLOBAL_SETS.readBlueprint(root, set, []);
			const field = fields.find(gives(`globals.${set}.`));
			return field && { field, values: values as LiveValues };
		}
		if ('taxonomy' in page) return undefined;
		const blueprint = await blueprintOf(page.collection);
		const field = blueprint?.fields.find(gives(''));
		if (!blueprint || !field) return undefined;
		return statesOf(blueprint, page.data).get(field.handle)?.hidden
			? undefined
			: { field, values: page as LiveValues };
	}

	/** Everything that the page tells in JSON-LD, and what it lacks for that. */
	async function structured(page: SeoSubject, siteUrl?: string) {
		const complete = (address: string) => (siteUrl ? new URL(address, siteUrl).href : address);
		const site = await openIndex(siteUrl);
		const address = 'taxonomy' in page ? page.address : site.addressOf(page);

		const urlOf = (text: string | undefined) => {
			if (!text || !URL.canParse(text, 'http://localhost')) return undefined;
			const { protocol } = new URL(text, 'http://localhost');
			return /^https?:$/.test(protocol) ? complete(text) : undefined;
		};
		async function read(name: string, kind: PropertyKind): Promise<JsonLdValue | undefined> {
			if (name === pageSources.description) {
				const texts = { ...(await general(page)).general, ...(await custom(page)) };
				return texts.meta_description || undefined;
			}
			if (name === pageSources.image) {
				const src = (await image(page, 'social'))?.image.src;
				return src && complete(src);
			}
			if (name === pageSources.modified) {
				const modified = address && site.pages.get(address)?.modified;
				return modified ? new Date(modified).toISOString() : undefined;
			}
			if (name === pageSources.url) return address && complete(address);
			if (name === pageSources.site) return complete(homeOf(page.locale));
			if (name === 'site_name') return (await siteName(page.locale)) || undefined;
			const found = await fieldFor(page, name, kind);
			if (!found) return undefined;
			const { field, values } = found;
			const value = values.data[field.handle];
			switch (kind) {
				case 'date':
					return typeof value === 'string' && value ? value : undefined;
				case 'number':
					return typeof value === 'number' ? value : undefined;
				case 'image': {
					for (const { asset } of assetUses(value)) {
						const file = await addressOfFile(project, asset);
						if (file?.isImage) return complete(file.href);
					}
					return undefined;
				}
				case 'url':
					return field.type === 'link'
						? urlOf((await findLink(project, values, field.handle))?.href)
						: // Without its protocol an address is not one of another site.
							typeof value === 'string' && /^(https?:\/\/|\/)/.test(value.trim())
							? urlOf(value.trim())
							: undefined;
				default: {
					const text = oneLine(await valueOf(page, name));
					return text && kind === 'person' ? { '@type': 'Person', name: text } : text || undefined;
				}
			}
		}

		const schemas: JsonLd[] = [];
		const gaps: SchemaGap[] = [];
		async function add(type: string, schema: ReturnType<typeof findSchema>, map: SchemaMap) {
			if (!schema) return;
			const built = await buildSchema(type, schema, map, read);
			if (built.value) schemas.push(built.value);
			for (const property of built.gaps) {
				const { label, required } = schema.properties[property]!;
				gaps.push({ type, label, isRequired: required === true });
			}
		}
		if (isHome(page)) {
			for (const name of siteSchemaNames) {
				const map = settings[name];
				if (map) await add(siteSchemas[name].type, siteSchemas[name], map);
			}
		}
		const own = 'taxonomy' in page ? undefined : (await defaultsOf(page)).schema;
		if (own) await add(own.type, findSchema(config, own.type), own.map ?? {});
		const titleAt = (at: string) => {
			const one = site.pages.get(at);
			return one?.locale === page.locale ? one.title : undefined;
		};
		const breadcrumbs =
			address && buildBreadcrumbs(address, homeOf(page.locale), titleAt, complete);
		if (breadcrumbs) schemas.push(breadcrumbs);
		return { schemas, gaps };
	}

	return structured;
}
