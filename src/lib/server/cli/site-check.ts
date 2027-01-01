import { join, relative } from 'node:path';
import { PAGES } from '../../admin-path.ts';
import { listContainers, readLibrary, storeOf } from '../assets/assets.ts';
import type { Container } from '../assets/asset-schemas.ts';
import { roleSchema } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import {
	BlueprintNotFoundError,
	checkBlueprint,
	findOwner,
	openBlueprint,
} from '../blueprints/blueprint-files.ts';
import { ownerAreas } from '../../blueprint-draft.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { FieldError } from '../../field-types.ts';
import { listFieldsets } from '../blueprints/fieldsets.ts';
import {
	contentFolder,
	entryPath,
	listRefs,
	loadEntry,
	originOf,
	parseEntryFileName,
	TREE_PATH,
} from '../content/entry-files.ts';
import type { EntryRef, Project } from '../content/entry-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { findWarnings, pathOf } from '../content/page-checks.ts';
import { checkComplete, checkValues, findRepeats } from '../content/publishing.ts';
import { treeSchema } from '../content/tree.ts';
import { formSchema } from '../forms/forms.ts';
import { reviewApply } from '../globals/global-impact.ts';
import {
	GLOBAL_SETS,
	listSets,
	listVersions,
	setPath,
	setSchema,
	type GlobalSet,
	type SetKind,
} from '../globals/globals.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { canonicalErrors } from '../seo/seo-checks.ts';
import { redirectsPath } from '../seo/redirects.ts';
import { redirectsSchema } from '../seo/redirect-schemas.ts';
import { readSeo } from '../seo/seo-settings.ts';
import { readSettings, settingsPath } from '../settings/project-settings.ts';
import { collectionSchema, listCollections, type Collection } from '../storage/collections.ts';
import { InvalidFileError, isBrokenFile, listFiles, readYaml } from '../storage/files.ts';
import { isStyleKind, listStyles, stylePath } from '../styles/shared-styles.ts';
import { reviewStyle } from '../styles/style-impact.ts';
import {
	listTaxonomies,
	readTermPages,
	readTermsIn,
	taxonomyFolder,
} from '../taxonomies/taxonomies.ts';
import { reviewSection } from '../templates/section-impact.ts';
import { reviewVariant } from '../templates/template-impact.ts';
import {
	layoutBlockers,
	listVariants,
	SECTIONS_KIND,
	TEMPLATES_KIND,
} from '../templates/templates.ts';
import type { Problem } from './cli-types.ts';
import { lostLinks, lostTranslations, type LostLink, type Targets } from './lost-links.ts';
import { lostSharedStyles, lostStyles, type LostStyle } from './lost-styles.ts';

/** The command line belongs to whoever has the files, so nothing is hidden from it. */
const ALL: Access = { admin: true, roles: [] };

/**
 * Every problem of the files of a site, found with the checks that the CMS itself makes before it
 * publishes. Only reads. One broken file never hides the problems of the others.
 */
export async function checkSite(project: Project): Promise<Problem[]> {
	const { root, config } = project;
	const problems: Problem[] = [];
	const known = new Set<string>();
	const add = (severity: Problem['severity'], file: string, message: string, path?: string) => {
		const name = file.startsWith(root) ? relative(root, file) : file;
		const key = JSON.stringify([name, path, message]);
		if (known.has(key)) return;
		known.add(key);
		problems.push({ severity, file: name, ...(path && { path }), message });
	};
	/** `file` is where the trouble is, unless the error names another one. */
	const attempt = async <T>(file: string, work: () => Promise<T>): Promise<T | undefined> => {
		try {
			return await work();
		} catch (error) {
			if (error instanceof InvalidFileError) {
				add('error', error.file, error.message.replace(/^Invalid file .*\n/, ''));
				return undefined;
			}
			if (!isBrokenFile(error) && !(error instanceof Error)) throw error;
			add('error', file, (error as Error).message.replaceAll(`${root}/`, ''));
			return undefined;
		}
	};
	const addAll = (file: string, errors: readonly FieldError[]) => {
		for (const error of errors) add('error', file, error.message, pathOf(error) || undefined);
	};
	const addLost = (file: string, lost: readonly (LostStyle | LostLink)[]) => {
		for (const { path, message } of lost) add('warning', file, message, path);
	};
	const locales = new Set(config.sites.map(({ locale }) => locale));
	const listed = config.sites.map(({ locale }) => locale).join(', ');
	const origin = originOf(project);

	/** Each definition by itself first: a list stops at the first one that is broken. */
	const readEach = async (
		folder: string,
		pattern: RegExp,
		schema: Parameters<typeof readYaml>[1],
	) => {
		let isWhole = true;
		for (const name of await listFiles(join(root, folder))) {
			const path = join(root, folder, name);
			if (!name.endsWith('.yaml')) continue;
			if (!pattern.test(name)) {
				add('error', path, 'The CMS does not read a file with this name. Use a-z, 0-9, - and _');
				continue;
			}
			if (!(await attempt(path, () => readYaml(path, schema)))) isWhole = false;
		}
		return isWhole;
	};

	await attempt(settingsPath(root), () => readSettings(root));
	await attempt('seo/settings.yaml', () => readSeo(root));
	await attempt(redirectsPath(root), () => readYaml(redirectsPath(root), redirectsSchema));
	await readEach('roles', /^[a-z0-9_-]+\.yaml$/, roleSchema);
	await readEach('collections', /^[a-z0-9_-]+\.yaml$/, collectionSchema);

	const containers = await attempt('assets', () => listContainers(root));
	const files = new Set<string>();
	for (const container of containers ?? []) {
		if (container.disk === 'site') await checkLibrary(container);
	}
	async function checkLibrary(container: Container) {
		await attempt(`assets/${container.handle}.yaml`, async () => {
			const { assets } = await readLibrary(root, container);
			for (const { id } of assets) files.add(id);
			const { disk, at } = storeOf(root, container);
			const { files: stored } = await disk.list(at(''));
			const described = new Set(
				assets.map(({ folder, name }) => (folder ? `${folder}/${name}` : name)),
			);
			for (const path of stored.keys()) {
				if (path.split('/').some((part) => part.startsWith('.')) || path.endsWith('.yaml'))
					continue;
				if (described.has(path)) continue;
				add(
					'warning',
					`assets/${container.root}/${path}`,
					'The CMS does not see this file: it has no description next to it. Upload it in Assets',
				);
			}
		});
	}

	const collections = await attempt('collections', () => listCollections(root));
	const taxonomies = await attempt('taxonomies', () => listTaxonomies(root));
	const sets: Record<'globals' | 'navigation' | 'templates' | 'sections', GlobalSet[]> = {
		globals: [],
		navigation: [],
		templates: [],
		sections: [],
	};
	for (const kind of [GLOBAL_SETS, MENUS_KIND, TEMPLATES_KIND, SECTIONS_KIND]) {
		for (const handle of await listFiles(join(root, kind.area))) {
			if (handle.startsWith('.')) continue;
			const path = setPath(root, kind, handle);
			await attempt(path, async () => {
				if (await readYaml(path, setSchema)) return;
				add('error', path, 'The file is missing, so the CMS does not see the folder');
			});
		}
		sets[kind.area as keyof typeof sets] =
			(await attempt(kind.area, () => listSets(root, kind, readYaml))) ?? [];
	}

	// ——— Blueprints ———
	const owners = [
		...(collections ?? []).map(({ handle }) => ['collections', handle] as const),
		...(taxonomies ?? []).map(({ handle }) => ['taxonomies', handle] as const),
		...sets.globals.map(({ handle }) => ['globals', handle] as const),
		...sets.navigation.map(({ handle }) => ['navigation', handle] as const),
		...(await listFieldsets(root)).map((handle) => ['fieldsets', handle] as const),
	];
	const broken = new Set<string>();
	for (const [area, handle] of owners) {
		await attempt(`blueprints/${area}/${handle}`, async () => {
			const owner = await findOwner(root, area, handle).catch((error: unknown) => {
				if (error instanceof BlueprintNotFoundError) return undefined;
				throw error;
			});
			if (!owner) return;
			const open = await openBlueprint(root, owner).catch((error: Error) => {
				broken.add(`${area}/${handle}`);
				add('error', owner.path, error.message.replace(/^Invalid file .*\n/, ''));
			});
			if (!open) return;
			if (area === 'collections' && open.version === undefined) {
				broken.add(`${area}/${handle}`);
				add('error', `collections/${handle}.yaml`, `There is no ${owner.path}`, 'blueprint');
				return;
			}
			addAll(
				owner.path,
				await checkBlueprint(root, owner, { title: '', fields: [] }, open.blueprint),
			);
			for (const { handle: field, settings } of open.unknown) {
				for (const setting of settings) {
					add('warning', owner.path, `The CMS does not know the setting “${setting}”`, field);
				}
			}
			for (const field of open.blueprint.fields) {
				if (field.type !== 'unsupported') continue;
				add('error', owner.path, `There is no field type “${field.originalType}”`, field.handle);
			}
		});
	}
	const usedAreas: readonly string[] = ownerAreas;
	for (const area of await listFiles(join(root, 'blueprints'))) {
		if (usedAreas.includes(area) || area.startsWith('.')) continue;
		add('warning', `blueprints/${area}`, `The CMS reads only ${usedAreas.join(', ')} here`);
	}

	// ——— What content can lead to ———
	const entries = new Set<string>();
	for (const { handle } of collections ?? []) {
		for (const { key } of await listRefs(root, handle)) entries.add(`${handle}/${key}`);
	}
	const termNames = new Set<string>();
	for (const { handle } of taxonomies ?? []) {
		await attempt(`taxonomies/${handle}`, async () => {
			const all = await readTermsIn(taxonomyFolder(root, handle), handle, readYaml);
			for (const { key } of all) termNames.add(`${handle}/${key}`);
		});
	}
	const forms = new Set<string>();
	for (const name of await listFiles(join(root, 'forms'))) {
		if (name.startsWith('.')) continue;
		const path = join(root, 'forms', name, 'form.yaml');
		const form = await attempt(path, () => readYaml(path, formSchema));
		if (form) forms.add(form.data.id);
	}
	const targets: Targets = {
		...(collections && {
			entry: entries,
			entries_of: new Set(collections.map((one) => one.handle)),
		}),
		...(taxonomies && { term: termNames }),
		form: forms,
		// Files on other disks are not looked at.
		...(containers?.every(({ disk }) => disk === 'site') && { asset: files }),
	};
	const layouts = new Set(sets.templates.map(({ handle }) => handle));
	for (const { handle, template } of collections ?? []) {
		if (!template || layouts.has(template)) continue;
		add('error', `collections/${handle}.yaml`, `There is no template “${template}”`, 'template');
	}

	// ——— Entries ———
	const handles = new Set(collections?.map(({ handle }) => handle));
	if (collections) {
		for (const folder of await listFiles(join(root, 'content'))) {
			if (folder.startsWith('.') || handles.has(folder)) continue;
			add('error', `content/${folder}`, `There is no collection “${folder}”`);
		}
	}
	for (const collection of collections ?? []) {
		if (!broken.has(`collections/${collection.handle}`)) await checkEntries(collection);
	}
	async function checkEntries(collection: Collection) {
		const { handle } = collection;
		const folder = contentFolder(root, { collection: handle, key: '' });
		for (const name of await listFiles(folder)) {
			if (name.startsWith('.') || (handle === PAGES && name === 'tree.yaml')) continue;
			const parsed = parseEntryFileName(name);
			if (!parsed) {
				add(
					'error',
					join(folder, name),
					'The CMS does not read a file with this name. Use <key>.<locale>.yaml, the key of a-z, 0-9 and -',
				);
			} else if (!locales.has(parsed.locale)) {
				add(
					'error',
					join(folder, name),
					`The site has no language “${parsed.locale}”, only ${listed}`,
				);
			}
		}
		const blueprint = await attempt(`collections/${handle}.yaml`, () =>
			readBlueprint(root, collection),
		);
		if (!blueprint) return;
		const fields = new Set(blueprint.fields.map((field) => field.handle));
		const refs = (await listRefs(root, handle)).filter(({ locale }) => locales.has(locale));
		for (const ref of refs) {
			const place = (version: 'live' | 'draft') => relative(root, entryPath(root, ref, version));
			await attempt(place('live'), async () => {
				const entry = await loadEntry(root, ref);
				if (!entry) return;
				const source =
					ref.locale === origin ? undefined : await loadEntry(root, { ...ref, locale: origin });
				if (entry.live) await checkLive(ref, entry.live.data);
				if (entry.draft && entry.state !== 'published') {
					// A draft may be unfinished: this is what it needs before it can go live.
					const { errors, taken } = await checkValues(project, ref, entry.draft.data);
					for (const error of errors) {
						add(
							'warning',
							place('draft'),
							`To publish: ${error.message}`,
							pathOf(error) || undefined,
						);
					}
					if (taken) add('warning', place('draft'), `To publish: ${taken.message}`, 'slug');
				}
				for (const version of ['live', 'draft'] as const) {
					const data = entry[version]?.data ?? {};
					addLost(place(version), lostStyles(data));
					addLost(place(version), lostLinks(data, targets));
					if (source?.live) addLost(place(version), lostTranslations(data, source.live.data));
					for (const name of Object.keys(entry[version]?.data ?? {})) {
						if (fields.has(name) || SYSTEM.has(name)) continue;
						add('warning', place(version), 'The blueprint has no such field', name);
					}
				}
			});
		}
		async function checkLive(ref: EntryRef, own: Parameters<typeof checkValues>[2]) {
			const source =
				ref.locale === origin ? undefined : await loadEntry(root, { ...ref, locale: origin });
			const { data, errors } = await checkComplete(project, blueprint!, ref.locale, own, source);
			errors.push(...(await findRepeats(project, collection, blueprint!, ref, data)));
			errors.push(...(await layoutBlockers(project, collection, blueprint!, data)));
			if (collection.route) errors.push(...(await canonicalErrors(project, ref, own)));
			const file = entryPath(root, ref, 'live');
			addAll(file, errors);
			for (const { path, message } of await findWarnings(project, ref, {
				blueprint: blueprint!,
				data,
			})) {
				add('warning', file, message, path);
			}
		}
	}

	// ——— Addresses ———
	const live = await attempt('content', () => listLiveEntries(project));
	const terms = await attempt('taxonomies', () => readTermPages(root, config));
	const first = new Map<string, string>();
	for (const { entry, address } of live ?? []) {
		const file = entryPath(root, entry, 'live');
		const term = terms?.get(address);
		const other =
			first.get(address) ??
			(term && `taxonomies/${term.taxonomy.handle}/terms/${term.term.key}.yaml`);
		if (other) add('error', file, `${address} is already the address of ${other}`, 'slug');
		else first.set(address, relative(root, file));
	}
	const placed = new Set(
		live?.map(({ entry }) => `${entry.collection}/${entry.key}.${entry.locale}`),
	);
	for (const collection of collections ?? []) {
		if (!collection.route || !live) continue;
		for (const ref of await listRefs(root, collection.handle)) {
			if (placed.has(`${ref.collection}/${ref.key}.${ref.locale}`)) continue;
			await attempt(entryPath(root, ref, 'live'), async () => {
				const isLive = locales.has(ref.locale) && (await loadEntry(root, ref))?.live;
				if (!isLive) return;
				const why =
					collection.handle === PAGES ? ' It has no slug, or a page above it is not published' : '';
				add('error', entryPath(root, ref, 'live'), `It has no address on the site.${why}`, 'slug');
			});
		}
	}
	if (handles.has(PAGES)) {
		const tree = await attempt(TREE_PATH, () => readYaml(join(root, TREE_PATH), treeSchema));
		const keys = new Set((await listRefs(root, PAGES)).map(({ key }) => key));
		const inTree = new Set<string>();
		const walk = (nodes: NonNullable<typeof tree>['data']) => {
			for (const { page, children } of nodes) {
				if (inTree.has(page))
					add('warning', TREE_PATH, `“${page}” is here twice. The first place counts`);
				if (!keys.has(page)) add('warning', TREE_PATH, `“${page}” has no files in content/pages`);
				inTree.add(page);
				walk(children ?? []);
			}
		};
		walk(tree?.data ?? []);
		for (const key of keys) {
			if (inTree.has(key)) continue;
			add('warning', TREE_PATH, `“${key}” is not here, so it stands last at the top level`);
		}
	}

	// ——— Sets, templates, styles ———
	for (const [kind, all] of [
		[GLOBAL_SETS, sets.globals],
		[MENUS_KIND, sets.navigation],
	] as [SetKind, GlobalSet[]][]) {
		for (const set of all) {
			await attempt(setPath(root, kind, set.handle), async () => {
				for (const [locale, versions] of await listVersions(root, kind, set.handle)) {
					const published = versions.live;
					const file = join(
						root,
						kind.area,
						set.handle,
						`${locale}${published ? '' : '.draft'}.yaml`,
					);
					if (!locales.has(locale)) {
						add('error', file, `The site has no language “${locale}”, only ${listed}`);
						continue;
					}
					addAll(file, (await reviewApply(project, ALL, kind, set, locale)).errors);
					addLost(file, lostLinks((published ?? versions.draft)?.data, targets));
				}
			});
		}
	}
	for (const [kind, all, review] of [
		[TEMPLATES_KIND, sets.templates, reviewVariant],
		[SECTIONS_KIND, sets.sections, reviewSection],
	] as const) {
		for (const set of all) {
			await attempt(setPath(root, kind, set.handle), async () => {
				const variants = await listVariants(root, kind, set.handle);
				if (!variants.has('default')) {
					add(
						'warning',
						setPath(root, kind, set.handle),
						'It has no default.yaml, so nothing shows it',
					);
				}
				for (const [variant, { live: published, draft }] of variants) {
					const file = join(
						root,
						kind.area,
						set.handle,
						`${variant}${published ? '' : '.draft'}.yaml`,
					);
					addAll(file, (await review(project, ALL, set, variant))?.errors ?? []);
					addLost(file, lostStyles((published ?? draft)?.data));
					addLost(file, lostLinks((published ?? draft)?.data, targets));
				}
			});
		}
	}
	for (const kind of await listFiles(join(root, 'styles'))) {
		if (!isStyleKind(kind)) continue;
		await attempt(`styles/${kind}`, async () => {
			for (const [handle, { live: published, draft }] of await listStyles(root, kind, readYaml)) {
				const file = stylePath(root, kind, handle, published ? 'live' : 'draft');
				addAll(file, (await reviewStyle(project, ALL, kind, handle))?.errors ?? []);
				addLost(file, lostSharedStyles(kind, (published ?? draft)?.data.styles));
			}
		});
	}
	const rank = { error: 0, warning: 1 };
	return problems.sort(
		(a, b) => rank[a.severity] - rank[b.severity] || a.file.localeCompare(b.file, 'en'),
	);
}

/** Written by the CMS next to the fields of the blueprint. */
const SYSTEM = new Set(['author', 'translated_from']);
