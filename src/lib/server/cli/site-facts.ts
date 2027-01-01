import { isStructure } from '../../structure.ts';
import { componentsOf } from '../visual/components.ts';
import { listContainers } from '../assets/assets.ts';
import { findOwner, listOwners, openBlueprint } from '../blueprints/blueprint-files.ts';
import { readBlueprint, readMenuBlueprint } from '../blueprints/blueprint-read.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { listEntries, originOf } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { listForms } from '../forms/forms.ts';
import { GLOBAL_SETS, listSets } from '../globals/globals.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { listCollections } from '../storage/collections.ts';
import { listStyles, themeOf } from '../styles/shared-styles.ts';
import { listTaxonomies, listTerms, readTermPages } from '../taxonomies/taxonomies.ts';
import { SECTIONS_KIND, TEMPLATES_KIND } from '../templates/templates.ts';
import { cmsVersion } from '../utilities/updates.ts';
import { CliError } from './cli-types.ts';

/** What the site is made of, in short. */
export async function describeSite(project: Project) {
	const { root, config } = project;
	const collections = await Promise.all(
		(await listCollections(root)).map(async ({ handle, title, route, template }) => {
			const entries = await listEntries(root, handle);
			return {
				handle,
				title,
				...(route && { route }),
				...(template && { template }),
				entries: new Set(entries.map(({ key }) => key)).size,
				live: entries.filter(({ live }) => live).length,
				drafts: entries.filter(({ state }) => state !== 'published').length,
			};
		}),
	);
	const named = ({ handle, title }: { handle: string; title: string }) => ({ handle, title });
	const setsOf = async (kind: typeof GLOBAL_SETS) => (await listSets(root, kind)).map(named);
	const components = componentsOf(root);
	return {
		name: config.name,
		cms: cmsVersion,
		root,
		sites: config.sites,
		origin: originOf(project),
		collections,
		taxonomies: await Promise.all(
			(await listTaxonomies(root)).map(async ({ handle, title, route }) => ({
				handle,
				title,
				...(route && { route }),
				terms: (await listTerms(root, handle, originOf(project))).length,
			})),
		),
		globals: await setsOf(GLOBAL_SETS),
		menus: await setsOf(MENUS_KIND),
		templates: await setsOf(TEMPLATES_KIND),
		sections: await setsOf(SECTIONS_KIND),
		forms: (await listForms(root)).map(({ handle, title, id }) => ({ handle, title, id })),
		assets: (await listContainers(root)).map(({ handle, title, disk, types }) => ({
			handle,
			title,
			disk,
			types,
		})),
		components: {
			own: Object.keys(config.components ?? {}),
			builtIn: Object.keys(components).filter((name) => !config.components?.[name]),
		},
		variables: [...themeOf(root).variables].map(([handle, { group, value }]) => ({
			handle,
			group,
			value,
			css: `var(--snaga-${handle})`,
		})),
		classes: [...(await listStyles(root, 'classes')).keys()],
	};
}
export type SiteFacts = Awaited<ReturnType<typeof describeSite>>;

/** Every public address with what stands behind it. */
export async function listRoutes(project: Project) {
	const { root, config } = project;
	const entries = (await listLiveEntries(project)).map(({ entry, address }) => ({
		address,
		locale: entry.locale,
		kind: 'entry' as const,
		file: `content/${entry.collection}/${entry.key}.${entry.locale}.yaml`,
		title: entry.data.title ?? entry.key,
	}));
	const terms = [...(await readTermPages(root, config))].map(([address, page]) => ({
		address,
		locale: page.locale,
		kind: 'term' as const,
		file: `taxonomies/${page.taxonomy.handle}/terms/${page.term.key}.yaml`,
		title: page.term.key,
	}));
	return [...entries, ...terms].sort((a, b) => (a.address < b.address ? -1 : 1));
}

interface FieldFacts {
	handle: string;
	type: string;
	label: string;
	required?: boolean;
	localizable?: boolean;
	settings?: Record<string, unknown>;
	fields?: FieldFacts[];
}

/** `settings` is what makes the field different from a plain one of its type. */
function describeField(field: Field): FieldFacts {
	const { handle, type, label, ...rest } = field as Field & Record<string, unknown>;
	const settings = Object.fromEntries(
		Object.entries(rest).filter(
			([name, value]) =>
				!['localizable', 'fields', 'components', 'system', 'sections', 'required'].includes(name) &&
				value !== undefined,
		),
	);
	return {
		handle,
		type: field.type === 'unsupported' ? field.originalType : type,
		label,
		...('required' in field && field.required ? { required: true } : {}),
		// Every language has its own value, unless the blueprint says otherwise.
		...('localizable' in field && field.localizable === false ? { localizable: false } : {}),
		...(Object.keys(settings).length > 0 && { settings }),
		...(isStructure(field) && { fields: field.fields.map(describeField) }),
	};
}

export async function describeFields({ root }: Project, name: string | undefined) {
	const owners = [
		...(await listOwners(root)).map(({ area, handle }) => ({ area: area as string, handle })),
	];
	if (!name) return owners.map(({ area, handle }) => `${area}/${handle}`);
	const [first = '', second] = name.split('/');
	const matches = owners.filter(({ area, handle }) =>
		second === undefined ? handle === first : area === first && handle === second,
	);
	const isFieldset = first === 'fieldsets' && second !== undefined;
	const names = owners.map(({ area, handle }) => `${area}/${handle}`).join(', ');
	if (matches.length > 1) {
		const found = matches.map(({ area, handle }) => `${area}/${handle}`).join(' or ');
		throw new CliError(`Say which one: ${found}`);
	}
	const match = isFieldset ? { area: 'fieldsets', handle: second } : matches[0];
	if (!match) throw new CliError(`Nothing has the name “${name}”. There are: ${names}`);
	const { area, handle } = match;
	if (area === 'navigation') {
		const { itemFields, maxDepth } = await readMenuBlueprint(root, handle);
		return { owner: `${area}/${handle}`, maxDepth, fields: itemFields.map(describeField) };
	}
	const owner = await findOwner(root, area, handle);
	// With what the CMS adds, such as the fields of SEO, so that it is all that a file can have.
	const { fields } = owner.collection
		? await readBlueprint(root, owner.collection)
		: (await openBlueprint(root, owner)).blueprint;
	return { owner: `${area}/${handle}`, blueprint: owner.path, fields: fields.map(describeField) };
}

export function describeComponents({ root, config }: Project, name: string | undefined) {
	const all = Object.entries(componentsOf(root)).map(([handle, info]) => ({
		handle,
		label: info.label,
		group: info.group,
		own: Object.hasOwn(config.components ?? {}, handle),
		...(info.description && { description: info.description }),
		...(info.parents && { parents: info.parents }),
		fields: info.fields.map(describeField),
		slots: info.slots,
		styles: info.styles,
	}));
	if (!name) return all;
	const one = all.find(({ handle }) => handle === name);
	if (one) return one;
	throw new CliError(
		`There is no component “${name}”. There are: ${all.map(({ handle }) => handle).join(', ')}`,
	);
}
