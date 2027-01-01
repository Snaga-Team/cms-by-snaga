import { allBindings } from '../../bindings.ts';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { listShownEntries, titleOf } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { MOST_CHOICES } from '../content/related.ts';
import { listCollections } from '../storage/collections.ts';
import { findSectionUses } from '../templates/section-impact.ts';
import { listVariants, nodesOf, sectionChoices, SECTIONS_KIND } from '../templates/templates.ts';
import type { SampleChoices, SetSample, SetSamples } from './globals-types.ts';

export const NO_SAMPLES: SetSamples = {
	samples: [],
	more: false,
	live: 0,
	drafts: 0,
	sections: [],
	section: '',
};

/** Pages in one language that the person may see. */
export async function listSamples(
	project: Project,
	access: Access,
	locale: string,
): Promise<SetSample[]> {
	const { root } = project;
	const live = new Set(
		(await listLiveEntries(project)).flatMap(({ entry }) =>
			entry.locale === locale ? [idOf(entry)] : [],
		),
	);
	const samples: SetSample[] = [];
	for (const { handle, route } of await listCollections(root)) {
		if (!route || !can(access, 'view', handle, locale)) continue;
		for (const entry of await listShownEntries(root, handle)) {
			if (entry.locale !== locale) continue;
			const id = idOf(entry);
			samples.push({ id, title: titleOf(entry), isLive: live.has(id) });
		}
	}
	return samples.sort((a, b) => Number(b.isLive) - Number(a.isLive));
}

const idOf = ({ collection, key }: { collection: string; key: string }) => `${collection}/${key}`;

async function pagesWith(project: Project, section: string, locale: string): Promise<Set<string>> {
	const { pages } = await findSectionUses(project, section);
	return new Set(pages.filter((page) => page.locale === locale).map(idOf));
}

/** `of`: all that can be chosen. `id` asks for the chosen one, wherever it is in the list. */
export function chooseSamples(of: SetSample[], search = '', id?: string): SampleChoices {
	const wanted = search.trim().toLowerCase();
	const found = of.filter((one) => `${one.title}\n${one.id}`.toLowerCase().includes(wanted));
	const live = of.filter(({ isLive }) => isLive).length;
	return {
		samples: found.slice(0, MOST_CHOICES),
		more: found.length > MOST_CHOICES,
		live,
		drafts: of.length - live,
		selected: of.find((one) => one.id === id),
	};
}

/** For the form of a global set: the pages and the sections that show them. */
export async function samplesFor(
	project: Project,
	access: Access,
	global: string,
	locale: string,
): Promise<SetSamples> {
	const { root } = project;
	const all = await listSamples(project, access, locale);
	const sections: SetSamples['sections'] = [];
	let first: { handle: string; pages: Set<string> } | undefined;
	for (const { handle, title } of await sectionChoices(root)) {
		const pages = await pagesWith(project, handle, locale);
		if (!all.some(({ id }) => pages.has(id))) continue;
		const variants = [...(await listVariants(root, SECTIONS_KIND, handle)).values()];
		const sources = variants.flatMap(({ live }) => (live ? allBindings(nodesOf(live.data)) : []));
		const isBound = sources.some(({ source }) => 'global' in source && source.global === global);
		sections.push({ handle, title });
		// The set is most likely seen in a section that takes values from it.
		if (isBound) first ??= { handle, pages };
	}
	const shown = first ? all.filter(({ id }) => first.pages.has(id)) : all;
	return { ...chooseSamples(shown), sections, section: first?.handle ?? '' };
}

/** `GET globals/<handle>/samples`: pages for the preview, all of them or those with a section. */
export async function findSamples(
	project: Project,
	access: Access,
	locale: string,
	query: URLSearchParams,
): Promise<SampleChoices> {
	const all = await listSamples(project, access, locale);
	const section = query.get('section');
	// A handle that no section has finds nothing: it never becomes a path.
	const known = (await sectionChoices(project.root)).some(({ handle }) => handle === section);
	const pages = section && known ? await pagesWith(project, section, locale) : undefined;
	const of = section ? all.filter(({ id }) => pages?.has(id)) : all;
	return chooseSamples(of, query.get('search') ?? '', query.get('id') ?? undefined);
}
