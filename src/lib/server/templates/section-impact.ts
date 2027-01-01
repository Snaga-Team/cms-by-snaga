import { sectionsIn, type CompositionNode } from '../../composition.ts';
import { inherit, originOnly } from '../content/translations.ts';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { FieldError } from '../../field-types.ts';
import { listCollections } from '../storage/collections.ts';
import { checkComplete } from '../content/publishing.ts';
import { listEntries, originOf, titleOf } from '../content/entry-files.ts';
import type { EntryData, EntryRef, Project } from '../content/entry-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { readAddresses } from '../content/addresses.ts';
import { listSets, type GlobalSet } from '../globals/globals.ts';
import { hashOf, versionsIn } from './template-impact.ts';
import type { VariantImpact } from './template-impact-types.ts';
import { sharedStyleErrors } from '../styles/shared-styles.ts';
import {
	DEFAULT,
	layoutErrors,
	listVariants,
	liveVariant,
	liveVariants,
	nodesOf,
	readVariantBlueprint,
	SECTIONS_KIND,
	sourceErrors,
	templateOf,
	TEMPLATES_KIND,
	titleOfVariant,
	variantFrom,
} from './templates.ts';
import type { SectionPage } from './section-impact-types.ts';

interface PageUse extends SectionPage, EntryRef {
	/** What each place in it asks for. */
	wanted: string[];
	/** The template brings the section, not the page itself. */
	inTemplate: boolean;
}
/** A template with the section, whether or not any page has it. */
export interface SectionHolder {
	handle: string;
	title: string;
	/** Of the template. */
	variant: { handle: string; title: string };
	state: 'live' | 'draft';
}
interface HolderUse extends SectionHolder {
	wanted: string[];
}

/** Everything that names the section, in what the site shows and in drafts. */
export const findSectionUses = (project: Project, section: string) =>
	findNodeUses(project, (nodes) =>
		sectionsIn(nodes).flatMap((one) => (one.section === section ? [one.variant ?? DEFAULT] : [])),
	);

/**
 * Pages and templates whose elements have something. `wantedIn` tells what it is: elements of a
 * template are asked about once for each page that shows them.
 */
export async function findNodeUses(
	project: Project,
	wantedIn: (nodes: readonly CompositionNode[]) => string[],
): Promise<{ pages: PageUse[]; templates: HolderUse[] }> {
	const { root } = project;
	const templates: HolderUse[] = [];
	const layouts = new Map<string, { title: string; live: Map<string, string[]> }>();
	for (const { handle, title } of await listSets(root, TEMPLATES_KIND)) {
		const live = new Map<string, string[]>();
		for (const [name, versions] of await listVariants(root, TEMPLATES_KIND, handle)) {
			if (versions.live) live.set(name, wantedIn(nodesOf(versions.live.data)));
			for (const state of ['live', 'draft'] as const) {
				const file = versions[state];
				const wanted = file ? wantedIn(nodesOf(file.data)) : [];
				if (wanted.length === 0) continue;
				const variant = { handle: name, title: titleOfVariant(name, versions) };
				templates.push({ handle, title, variant, state, wanted });
			}
		}
		layouts.set(handle, { title, live });
	}

	const origin = originOf(project);
	const shown = new Map(
		(await listLiveEntries(project)).map(({ entry, address }) => [
			`${entry.collection}/${entry.key}.${entry.locale}`,
			{ data: entry.data as EntryData, address },
		]),
	);
	const pages: PageUse[] = [];
	for (const collection of await listCollections(root)) {
		const { fields } = await readBlueprint(root, collection);
		const locked = originOnly({ fields });
		const editors = fields.flatMap(({ type, handle }) =>
			type === 'visual_editor' ? [handle] : [],
		);
		const entries = await listEntries(root, collection.handle);
		const addresses = await readAddresses(project, collection, undefined, entries);
		const find = (data: EntryData) => {
			const wanted = editors.flatMap((field) => wantedIn(nodesOf({ editor: data[field] })));
			// Without an address there is no page, so no template either.
			const layout = collection.route && layouts.get(templateOf(collection, data) ?? '');
			const variant = layout && variantFrom(new Set(layout.live.keys()), data);
			const around = (variant !== undefined && layout && layout.live.get(variant)) || [];
			return {
				wanted: [...new Set([...wanted, ...around])],
				inTemplate: around.length > 0,
				source: around.length > 0 && layout ? layout.title : collection.title,
			};
		};
		for (const entry of entries) {
			const { key, locale } = entry;
			const ref = { collection: collection.handle, key, locale };
			const first =
				locale === origin
					? undefined
					: entries.find((one) => one.key === key && one.locale === origin);
			/** A translation shows what it does not have in the origin. */
			const whole = (version: 'live' | 'draft') => {
				const own = entry[version]?.data;
				const source = first?.[version]?.data ?? first?.live?.data;
				return own && inherit(own, source, locked);
			};
			const visited = shown.get(`${collection.handle}/${key}.${locale}`);
			const live = visited?.data ?? whole('live');
			const draft = whole('draft');
			const found = live && find(live);
			const next = draft && find(draft);
			const title = titleOf(entry);
			if (found && found.wanted.length > 0) {
				const { address } = visited ?? {};
				pages.push({ ...ref, title, address, state: 'live', ...found });
			}
			// What a draft adds to a live page is still not on the site.
			const added = next?.wanted.filter((one) => !found?.wanted.includes(one)) ?? [];
			if (next && added.length > 0) {
				const address = addresses.planned(ref, draft!.slug);
				pages.push({ ...ref, title, address, state: 'draft', ...next, wanted: added });
			}
		}
	}
	const order = ({ state, address = '', title }: SectionPage) =>
		`${state === 'live' ? 0 : 1} ${address} ${title}`;
	return { pages: pages.sort((a, b) => (order(a) < order(b) ? -1 : 1)), templates };
}
export const seesUse = (access: Access) => (use: PageUse) =>
	can(access, 'view', use.collection, use.locale);
export const showPage = ({ title, address, locale, state, source }: PageUse): SectionPage => ({
	title,
	address,
	locale,
	state,
	source,
});

/**
 * What publishing a variant of the section changes. The person has to see every page that it reaches:
 * a change of a page that nobody looked at must not get to the site.
 */
export async function reviewSection(
	project: Project,
	access: Access,
	section: GlobalSet,
	variant: string,
): Promise<VariantImpact | undefined> {
	const { root } = project;
	const variants = await listVariants(root, SECTIONS_KIND, section.handle);
	const own = variants.get(variant);
	if (!own) return undefined;
	const after = (own.draft ?? own.live)!.data;
	const next = new Set([...liveVariants(variants), variant]);
	const uses = await findSectionUses(project, section.handle);
	const isReached = ({ wanted }: PageUse) =>
		wanted.some((one) => liveVariant(next, one) === variant);
	const reached = uses.pages.filter(isReached);
	const visible = reached.filter(seesUse(access));
	const hidden = visible.length < reached.length;

	const errors: FieldError[] = [];
	const blueprint = readVariantBlueprint(root, SECTIONS_KIND);
	const complete = await checkComplete(project, blueprint, originOf(project), after, undefined);
	errors.push(...complete.errors, ...layoutErrors(SECTIONS_KIND, after, 'publish'));
	const components = SECTIONS_KIND.components(root);
	// No entry stands behind a section, so there are no fields to take a value from.
	errors.push(...(await sourceErrors(project, 'editor', components, nodesOf(after), [[]])));
	errors.push(...(await sharedStyleErrors(root, 'editor', nodesOf(after))));
	if (hidden) {
		errors.push({
			handle: '',
			message:
				'Some pages with this section are closed to your role. Someone who can see all of them has to publish it',
		});
	}
	const inState = (state: SectionPage['state']) =>
		visible.filter((one) => one.state === state).map(showPage);
	return {
		collections: [],
		pages: inState('live').map((page) => ({ ...page, address: page.address ?? '' })),
		drafts: inState('draft'),
		hidden,
		keeping: uses.pages.filter((one) => one.state === 'live' && !isReached(one)).length,
		isNew: !own.live,
		before: own.live?.data,
		after,
		errors,
		seen: hashOf([section.version, versionsIn(variants), uses]),
	};
}

/** Who has the section or one of its variants. It can be deleted only when nobody has. */
export interface SectionUsage {
	pages: SectionPage[];
	templates: SectionHolder[];
	/** Pages that the person does not see. */
	hidden: number;
	seen: string;
}
export async function findSectionUsage(
	project: Project,
	access: Access,
	section: GlobalSet,
	variant?: string,
): Promise<{ usage: SectionUsage; isUsed: boolean }> {
	const uses = await findSectionUses(project, section.handle);
	const names = ({ wanted }: { wanted: string[] }) =>
		variant === undefined || wanted.includes(variant);
	const pages = uses.pages.filter(names);
	const templates = uses.templates.filter(names);
	const visible = pages.filter(seesUse(access));
	const variants = await listVariants(project.root, SECTIONS_KIND, section.handle);
	return {
		isUsed: pages.length + templates.length > 0,
		usage: {
			pages: visible.map(showPage),
			templates: templates.map(({ wanted: _, ...holder }) => holder),
			hidden: pages.length - visible.length,
			seen: hashOf([section.version, versionsIn(variants), uses]),
		},
	};
}
