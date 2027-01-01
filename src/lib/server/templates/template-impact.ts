import { createHash } from 'node:crypto';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { listCollections } from '../storage/collections.ts';
import { checkComplete } from '../content/publishing.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { originOf } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import type { AffectedPage } from '../globals/global-impact-types.ts';
import type { GlobalSet } from '../globals/globals.ts';
import { sharedStyleErrors } from '../styles/shared-styles.ts';
import {
	collectionsOf,
	fieldsOfAll,
	findUses,
	layoutErrors,
	listVariants,
	liveVariants,
	nodesOf,
	readVariantBlueprint,
	sectionErrors,
	sourceErrors,
	templateOf,
	TEMPLATES_KIND as KIND,
	titleOfVariant,
	variantFrom,
	type LayoutUse,
} from './templates.ts';
import type { VariantImpact } from './template-impact-types.ts';

export const hashOf = (value: unknown) =>
	createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const versionsIn = (variants: Awaited<ReturnType<typeof listVariants>>) =>
	[...variants].map(([name, { live, draft }]) => [name, live?.version, draft?.version]);

export async function reviewVariant(
	project: Project,
	access: Access,
	template: GlobalSet,
	variant: string,
): Promise<VariantImpact | undefined> {
	const { root } = project;
	const variants = await listVariants(root, KIND, template.handle);
	const own = variants.get(variant);
	if (!own) return undefined;
	const after = (own.draft ?? own.live)!.data;
	const now = liveVariants(variants);
	const next = new Set([...now, variant]);
	const collections = new Map((await listCollections(root)).map((one) => [one.handle, one]));
	const pages: (AffectedPage & { visible: boolean })[] = [];
	let keeping = 0;
	for (const { entry, address } of await listLiveEntries(project)) {
		const { collection, key, locale, data } = entry;
		if (templateOf(collections.get(collection)!, data) !== template.handle) continue;
		if (variantFrom(next, data) !== variant) {
			keeping++;
			continue;
		}
		const visible = can(access, 'view', collection, locale);
		pages.push({ title: data.title || key, address, locale, visible });
	}
	pages.sort((a, b) => (a.address < b.address ? -1 : 1));

	const users = await collectionsOf(project, template);
	const { errors } = await checkComplete(
		project,
		readVariantBlueprint(root, KIND),
		originOf(project),
		after,
		undefined,
	);
	errors.push(...layoutErrors(KIND, after, 'publish'));
	errors.push(...(await sectionErrors(root, 'editor', nodesOf(after))));
	errors.push(...(await sharedStyleErrors(root, 'editor', nodesOf(after))));
	errors.push(
		...(await sourceErrors(
			project,
			'editor',
			KIND.components(root),
			nodesOf(after),
			await fieldsOfAll(root, users),
		)),
	);
	return {
		collections: users.map(({ title }) => title),
		pages: pages.filter(({ visible }) => visible).map(({ visible: _, ...page }) => page),
		hidden: pages.some(({ visible }) => !visible),
		keeping,
		isNew: !own.live,
		before: own.live?.data,
		after,
		errors,
		seen: hashOf([template.version, versionsIn(variants), pages, keeping]),
	};
}

/** Who uses a template or one variant of it, to be asked before it is deleted. */
export interface TemplateUsage {
	/** Titles. Only when the whole template is asked about. */
	collections: string[];
	/** Only those the person may see. */
	entries: Pick<LayoutUse, 'collection' | 'key' | 'locale' | 'title'>[];
	hidden: number;
	/** What can take the place. */
	choices: { handle: string; title: string }[];
	seen: string;
}
/** With the entries themselves, for the change. */
export async function findTemplateUsage(
	project: Project,
	access: Access,
	template: GlobalSet,
	variant: string | undefined,
	others: { handle: string; title: string }[],
): Promise<{ usage: TemplateUsage; uses: Awaited<ReturnType<typeof findUses>> }> {
	const uses = await findUses(project, template.handle);
	const collections = variant === undefined ? uses.collections : [];
	const entries = uses.entries.filter(
		({ live, draft }) => variant === undefined || live === variant || draft === variant,
	);
	const visible = entries.filter((one) => can(access, 'view', one.collection, one.locale));
	const variants = await listVariants(project.root, KIND, template.handle);
	const usage: TemplateUsage = {
		collections: collections
			.filter((one) => one.template === template.handle)
			.map(({ title }) => title),
		entries: visible.map(({ collection, key, locale, title }) => ({
			collection,
			key,
			locale,
			title,
		})),
		hidden: entries.length - visible.length,
		choices:
			variant === undefined
				? others
				: [...variants].flatMap(([handle, versions]) =>
						versions.live && handle !== variant
							? [{ handle, title: titleOfVariant(handle, versions) }]
							: [],
					),
		seen: hashOf([
			template.version,
			versionsIn(variants),
			uses.collections.map(({ handle, template }) => [handle, template]),
			entries.map(({ collection, key, live, draft }) => [collection, key, live, draft]),
		]),
	};
	return { usage, uses: { collections, entries } };
}
