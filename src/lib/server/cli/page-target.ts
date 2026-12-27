import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { PAGES } from '../../admin-path.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Access } from '../access/access.ts';
import { createEntry, saveDraft } from '../content/drafts.ts';
import {
	entryPath,
	listVersionsOf,
	loadEntry,
	originOf,
	parseEntryFileName,
	TREE_PATH,
	type EntryData,
	type Project,
} from '../content/entry-files.ts';
import type { SeenVersions, Versions } from '../content/entry-types.ts';
import { publishEntry } from '../content/publishing.ts';
import { readSet, valuesPath } from '../globals/globals.ts';
import { listCollections } from '../storage/collections.ts';
import { inWriteQueue, isMissing, writeFileAtomic } from '../storage/files.ts';
import { publishVariant, reviewOf, saveVariant } from '../templates/template-changes.ts';
import {
	DEFAULT,
	isVariantHandle,
	loadVariant,
	readVariantBlueprint,
	SECTIONS_KIND,
	TEMPLATES_KIND,
} from '../templates/templates.ts';
import { CliError } from './cli-types.ts';

/** The command line belongs to whoever has the files. */
const ALL: Access = { admin: true, roles: [] };

/** A file with elements: an entry in one language, or a variant of a template or a section. */
export interface PageTarget {
	/** As it is written in a command: `pages/home.en`. */
	name: string;
	path(version: 'live' | 'draft'): string;
	load(): Promise<Versions | undefined>;
	fields: Field[];
	/** What the original language has, for a translation. */
	origin?: Versions | undefined;
	/** Undefined for what only the admin can create. */
	create?: (values: EntryData, parent: string | undefined) => Promise<unknown>;
	save(values: Record<string, unknown>, seen: SeenVersions): Promise<unknown>;
	publish(): Promise<unknown>;
}

export const seenOf = ({ live, draft }: Versions): SeenVersions => ({
	...(live && { live: live.version }),
	...(draft && { draft: draft.version }),
});

/**
 * `home`, `home.de`, `blog/first-post`, `templates/page`, `sections/cta/dark`, or the path of the file.
 * Names are checked here, before they become a path.
 */
export async function findTarget(project: Project, name: string): Promise<PageTarget> {
	const isFile = name.endsWith('.yaml');
	const parts = name.replace(/(\.draft)?\.yaml$/, '').split('/');
	if (isFile && parts[0] === 'content') parts.shift();
	else if (parts[0] === 'templates' || parts[0] === 'sections') {
		return findVariant(project, parts[0], parts[1] ?? '', parts[2] ?? DEFAULT, parts.length > 3);
	}
	const [stem = '', collection = PAGES, ...rest] = parts.reverse();
	const file = `${/\.[a-zA-Z-]+$/.test(stem) ? stem : `${stem}.${originOf(project)}`}.yaml`;
	const { key, locale } = parseEntryFileName(file) ?? {};
	if (!key || !locale || rest.length > 0) {
		throw new CliError(
			`“${name}” is not a page. Write home, home.de, blog/first-post, templates/page or sections/cta`,
		);
	}
	const locales = project.config.sites.map((site) => site.locale);
	if (!locales.includes(locale)) {
		throw new CliError(`The site has no language “${locale}”, only ${locales.join(', ')}`);
	}
	const { root } = project;
	const collections = await listCollections(root);
	const found = collections.find(({ handle }) => handle === collection);
	if (!found) {
		const all = collections.map(({ handle }) => handle).join(', ');
		throw new CliError(`There is no collection “${collection}”. There are: ${all}`);
	}
	const ref = { collection, key, locale };
	const origin = originOf(project);
	return {
		name: `${collection}/${key}.${locale}`,
		path: (version) => entryPath(root, ref, version),
		load: () => loadEntry(root, ref),
		fields: (await readBlueprint(root, found)).fields,
		origin: locale === origin ? undefined : await loadEntry(root, { ...ref, locale: origin }),
		async create(values, parent) {
			const isTranslation = (await listVersionsOf(root, ref)).length > 0;
			if (isTranslation) return saveDraft(project, ref, values, {});
			return createEntry(project, { ...ref, parent }, values);
		},
		save: (values, seen) => saveDraft(project, ref, values, seen),
		publish: async () => publishEntry(project, ref, seenOf((await loadEntry(root, ref))!)),
	};
}

async function findVariant(
	project: Project,
	area: 'templates' | 'sections',
	handle: string,
	variant: string,
	isTooLong: boolean,
): Promise<PageTarget> {
	const { root } = project;
	const kind = area === 'templates' ? TEMPLATES_KIND : SECTIONS_KIND;
	const set = await readSet(root, kind, handle);
	if (!set || !isVariantHandle(variant) || isTooLong) {
		throw new CliError(`There is no ${kind.thing} “${handle}/${variant}”`);
	}
	return {
		name: `${area}/${handle}/${variant}`,
		path: (version) => valuesPath(root, kind, handle, variant, version),
		load: () => loadVariant(root, kind, handle, variant),
		fields: readVariantBlueprint(root, kind).fields,
		save: (values, seen) => saveVariant(project, kind, handle, variant, values, seen),
		async publish() {
			const review = await reviewOf(kind)(project, ALL, set, variant);
			return publishVariant(project, ALL, kind, handle, variant, review?.seen ?? '');
		},
	};
}

/** Does the change, and puts the files that it writes back when a later step fails. */
export function inOneStep<T>(
	{ root }: Project,
	target: PageTarget,
	change: () => Promise<T>,
): Promise<T> {
	return inWriteQueue(async () => {
		const paths = [target.path('draft'), join(root, TREE_PATH)];
		const before = await Promise.all(
			paths.map((path) =>
				readFile(path).catch((error: unknown) => {
					if (isMissing(error)) return undefined;
					throw error;
				}),
			),
		);
		try {
			return await change();
		} catch (error) {
			for (const [index, path] of paths.entries()) {
				const text = before[index];
				const now = await readFile(path).catch(() => undefined);
				if (text && !now?.equals(text)) await writeFileAtomic(path, text);
				else if (!text && now) await rm(path);
			}
			throw error;
		}
	});
}
