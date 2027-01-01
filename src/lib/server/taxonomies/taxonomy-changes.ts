import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { stringify } from 'yaml';
import type { Cleanup } from '../cleanup.ts';
import { textIn } from '../../taxonomy.ts';
import {
	readTaxonomyFields,
	seoFields,
	taxonomyBlueprintPath,
} from '../blueprints/blueprint-read.ts';
import { swapReference } from '../blueprints/references-in.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../../field-types.ts';
import { KeyTakenError } from '../content/deleted.ts';
import {
	cleanFolders,
	deletedFolder,
	deleteFolder,
	describeNote,
	eraseFolder,
	exists,
	isOver,
	listDeleted,
	noteSchema,
	readDeletedFolder,
	restoreFolder,
	trashOf,
	type Deleted,
} from '../content/deleted-folders.ts';
import { InvalidFieldsError, invalid } from '../content/entry-errors.ts';
import { keyFrom } from '../content/drafts.ts';
import { requireLiveEntries } from '../content/live-entries.ts';
import type { EntryData, Project } from '../content/entry-types.ts';
import {
	HalfChangedError,
	inWriteQueue,
	listFiles,
	readYaml,
	writeFileAtomic,
} from '../storage/files.ts';
import { findReferences, rewriteReferences, toTerm } from '../assets/references.ts';
import {
	idOf,
	isTaxonomyHandle,
	isTermKey,
	listTerms,
	nameOf,
	outdatedTexts,
	readTaxonomy,
	readTerm,
	readTermPages,
	readTermsIn,
	taxonomyFolder,
	taxonomyPath,
	taxonomySchema,
	termAddress,
	termPath,
	termSchema,
	textsOf,
	type Taxonomy,
	type Term,
	type TermData,
} from './taxonomies.ts';
import type { TextsByField } from './taxonomies-types.ts';
import { BASES, withoutBases } from '../content/translations.ts';
import { collect } from '../assets/uses.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Taxonomies');

/** A term is one file, so the note is in the same one. */
const deletedTermSchema = noteSchema.extend({ term: termSchema });

/** Unknown and malformed names give the same error. */
export class TaxonomyNotFoundError extends Error {
	override name = 'TaxonomyNotFoundError';
}

export class TermChangedError extends Error {
	override name = 'TermChangedError';
	readonly current: Term;
	constructor(current: Term) {
		super('The term changed after it was opened');
		this.current = current;
	}
}
export class TaxonomyChangedError extends Error {
	override name = 'TaxonomyChangedError';
}

type DeletedTerm = Deleted & Pick<Term, 'taxonomy' | 'key' | 'data'>;
type DeletedTaxonomy = Deleted & Pick<Taxonomy, 'handle' | 'title' | 'route'>;

/** New texts by field and locale. An empty one removes the text. */
type TermChanges = TextsByField;

const AREA = 'taxonomies';
const deletedTerms = (root: string, taxonomy: string) =>
	join(taxonomyFolder(root, taxonomy), '.deleted');
const deletedTermPath = (root: string, taxonomy: string, key: string) =>
	join(deletedTerms(root, taxonomy), `${key}.yaml`);

const originOf = ({ config }: Project) => config.sites[0]!.locale;

async function requireTaxonomy(root: string, handle: string): Promise<Taxonomy> {
	const taxonomy = await readTaxonomy(root, handle);
	if (!taxonomy) throw new TaxonomyNotFoundError('Taxonomy not found');
	return taxonomy;
}
export async function requireTerm(root: string, taxonomy: string, key: string): Promise<Term> {
	const term = (await readTaxonomy(root, taxonomy)) && (await readTerm(root, taxonomy, key));
	if (!term) throw new TaxonomyNotFoundError('Term not found');
	return term;
}

/** Fields that the form of a term edits. The values of others stay as they are. */
export async function editableFields(root: string, taxonomy: string): Promise<Field[]> {
	const fields = await readTaxonomyFields(root, taxonomy);
	const { route, seo } = (await readTaxonomy(root, taxonomy)) ?? {};
	const hasSeo = route && seo?.fields !== false;
	return [...fields, ...(hasSeo ? seoFields() : [])].filter(
		({ type }) => type === 'text' || type === 'textarea',
	);
}

/** Slugs and addresses of `changed` that something else has, with the text to change. */
async function findTaken(
	project: Project,
	taxonomy: Pick<Taxonomy, 'handle' | 'route'>,
	changed: readonly Pick<Term, 'key' | 'data'>[],
	all: readonly Pick<Term, 'key' | 'data'>[],
): Promise<FieldError[]> {
	const { root, config } = project;
	const origin = originOf(project);
	const taken = new Set<string>();
	if (taxonomy.route) {
		for (const { address } of await requireLiveEntries(project)) taken.add(address);
		for (const [address, page] of await readTermPages(root, config)) {
			if (page.taxonomy.handle !== taxonomy.handle) taken.add(address);
		}
	}
	const errors = new Map<string, FieldError>();
	for (const term of changed) {
		for (const { locale } of config.sites) {
			const slug = textIn(term.data.slug, locale, origin);
			if (!slug) continue;
			const handle = `slug.${term.data.slug?.[locale] ? locale : origin}`;
			if (errors.has(handle)) continue;
			const other = all.find(
				({ key, data }) => key !== term.key && textIn(data.slug, locale, origin) === slug,
			);
			const address = termAddress(config, taxonomy, term, locale);
			if (other) {
				const name = nameOf(other, locale, origin);
				const message = `“${name}” already has the slug ${slug} in ${locale.toUpperCase()}`;
				errors.set(handle, { handle, message });
			} else if (address && taken.has(address)) {
				const message = `${decodeURI(address)} is already used by another page, entry or term`;
				errors.set(handle, { handle, message });
			}
		}
	}
	return [...errors.values()];
}

/** Throws what stands in the way of a new taxonomy. */
export async function requireFreeTaxonomy(
	{ root }: Pick<Project, 'root'>,
	handle: string,
): Promise<void> {
	if (!isTaxonomyHandle(handle)) throw invalid('handle', 'Choose another handle');
	if (await exists(taxonomyFolder(root, handle))) {
		throw invalid('handle', 'Another taxonomy has this handle');
	}
	// Entries still refer to its terms, so a new one would take over their references.
	if (await exists(deletedFolder(root, AREA, handle))) {
		throw invalid(
			'handle',
			'A deleted taxonomy has this handle. Restore it or delete it permanently first',
		);
	}
}

export function createTaxonomy(
	project: Project,
	{ handle, ...definition }: { handle: string; title: string; route?: string | undefined },
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		await requireFreeTaxonomy(project, handle);
		const blueprint = taxonomyBlueprintPath(root, handle);
		if (!(await exists(blueprint))) {
			const fields = [
				{ handle: 'title', type: 'text', required: true },
				{ handle: 'slug', type: 'text', required: true },
				{ handle: 'description', type: 'text' },
			];
			await writeFileAtomic(blueprint, stringify({ title: definition.title, fields }));
		}
		await writeFileAtomic(taxonomyPath(root, handle), stringify(definition));
	});
}

export function updateTaxonomy(
	project: Project,
	handle: string,
	{ seen, ...definition }: { seen: string; title: string; route?: string | undefined },
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const taxonomy = await requireTaxonomy(root, handle);
		if (taxonomy.version !== seen) throw new TaxonomyChangedError('The taxonomy changed');
		const { route } = definition;
		if (route && route !== taxonomy.route) {
			const terms = await listTerms(root, handle, originOf(project));
			const [first] = await findTaken(project, { handle, route }, terms, terms);
			if (first) throw invalid('route', first.message);
		}
		const { seo } = taxonomy;
		const next = { ...definition, ...(seo && { seo }) };
		await writeFileAtomic(taxonomyPath(root, handle), stringify(next, { lineWidth: 0 }));
	});
}

function applyChanges(
	project: Project,
	fields: readonly Field[],
	data: TermData,
	changes: TermChanges,
): TermData {
	const locales = project.config.sites.map(({ locale }) => locale);
	const next = { ...data };
	const errors: FieldError[] = [];
	for (const [name, texts] of Object.entries(changes)) {
		if (!fields.some(({ handle }) => handle === name)) {
			throw invalid(name, 'The blueprint has no such field');
		}
		const unknown = Object.keys(texts).find((locale) => !locales.includes(locale));
		if (unknown) throw invalid(name, 'The site has no such locale');
		const all = Object.entries({ ...textsOf(data, name), ...texts }).filter(([, text]) => text);
		if (all.length > 0) next[name] = Object.fromEntries(all);
		else delete next[name];
	}
	const origin = originOf(project);
	for (const { handle, label, required } of fields) {
		if (required && !textsOf(next, handle)[origin]) {
			errors.push({ handle: `${handle}.${origin}`, message: `${label} is required` });
		}
	}
	for (const [locale, slug] of Object.entries(textsOf(next, 'slug'))) {
		if (!/^[\p{L}\p{N}\p{M}_-]+$/u.test(slug)) {
			errors.push({ handle: `slug.${locale}`, message: 'Use only letters, digits, - and _' });
		}
	}
	if (errors.length > 0) throw new InvalidFieldsError(errors);
	return next;
}

const serializeTerm = ({ title, slug, [BASES]: bases, ...rest }: TermData) =>
	stringify({ title, slug, ...rest, ...(bases ? { [BASES]: bases } : {}) }, { lineWidth: 0 });

/**
 * Notes the former text of the origin for translations that did not change together with it. The
 * settings of SEO are one file with all locales too.
 */
export function noteOutdated<T extends TermData>(
	project: Project,
	before: T,
	next: T,
	changes: TermChanges,
	confirmed: Record<string, readonly string[]>,
): T {
	const origin = originOf(project);
	const known = outdatedTexts(before, origin);
	const notes: TextsByField = {};
	for (const field of Object.keys(withoutBases(next))) {
		const texts = textsOf(next, field);
		for (const locale of Object.keys(texts)) {
			const isChecked =
				(changes[field] && Object.hasOwn(changes[field], locale)) ||
				(Object.hasOwn(confirmed, field) && confirmed[field]!.includes(locale));
			if (locale === origin || isChecked) continue;
			const base = known[field]?.[locale] ?? textsOf(before, field)[origin] ?? '';
			if (base !== (texts[origin] ?? '')) (notes[field] ??= {})[locale] = base;
		}
	}
	const rest = withoutBases(next) as T;
	return Object.keys(notes).length > 0 ? { ...rest, [BASES]: notes } : rest;
}

export function createTerm(project: Project, handle: string, changes: TermChanges): Promise<Term> {
	return inWriteQueue(async () => {
		const { root } = project;
		const taxonomy = await requireTaxonomy(root, handle);
		const origin = originOf(project);
		const data = applyChanges(project, await editableFields(root, handle), {}, changes);
		const terms = await listTerms(root, handle, origin);
		const taken = new Set([
			...terms.map(({ key }) => key),
			...(await listFiles(deletedTerms(root, handle))).map((file) => file.replace(/\.yaml$/, '')),
		]);
		const base = keyFrom({ slug: data.slug?.[origin] }, 'term');
		let key = base;
		for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
		const errors = await findTaken(project, taxonomy, [{ key, data }], terms);
		if (errors.length > 0) throw new InvalidFieldsError(errors);
		await writeFileAtomic(termPath(root, handle, key), serializeTerm(data));
		return requireTerm(root, handle, key);
	});
}

export function saveTerm(
	project: Project,
	handle: string,
	key: string,
	changes: TermChanges,
	seen: string,
	/** Locales by field: outdated translations that are still right. */
	confirmed: Record<string, readonly string[]> = {},
): Promise<Term> {
	return inWriteQueue(async () => {
		const { root } = project;
		const taxonomy = await requireTaxonomy(root, handle);
		const term = await requireTerm(root, handle, key);
		if (term.version !== seen) throw new TermChangedError(term);
		const next = applyChanges(project, await editableFields(root, handle), term.data, changes);
		const data = noteOutdated(project, term.data, next, changes, confirmed);
		if (changes.slug) {
			const terms = await listTerms(root, handle, originOf(project));
			const errors = await findTaken(project, taxonomy, [{ key, data }], terms);
			if (errors.length > 0) throw new InvalidFieldsError(errors);
		}
		await writeFileAtomic(termPath(root, handle, key), serializeTerm(data));
		return requireTerm(root, handle, key);
	});
}

/**
 * Without `replacement` entries keep their references, and the site leaves them out until the term
 * is restored. With it either every entry gets the other term, or nothing changes.
 */
export function deleteTerm(
	project: Project,
	handle: string,
	key: string,
	by: string,
	replacement: string | undefined,
	guard: (term: Term) => Promise<void>,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const term = await requireTerm(root, handle, key);
		if (
			replacement !== undefined &&
			(replacement === key || !(await readTerm(root, handle, replacement)))
		) {
			throw invalid('replacement', 'Choose another term');
		}
		await guard(term);
		const copy = deletedTermPath(root, handle, key);
		if (await exists(copy)) throw new KeyTakenError('Already in Deleted');
		// While the term itself is there, its copy in Deleted does not count.
		const note = { deleted: new Date().toISOString(), by, term: term.data };
		await writeFileAtomic(copy, stringify(note, { lineWidth: 0 }));
		let replaced = false;
		try {
			if (replacement !== undefined) {
				const references = await collect(findReferences(root, toTerm(idOf(term))));
				const to = idOf({ taxonomy: handle, key: replacement });
				await rewriteReferences(
					root,
					references,
					(data) => swapReference('term', data, idOf(term), to) as EntryData,
				);
				replaced = references.length > 0;
			}
			await rm(termPath(root, handle, key));
		} catch (error) {
			await rm(copy, { force: true }).catch(logError);
			if (!replaced) throw error;
			throw new HalfChangedError('The term was replaced, but not deleted', { cause: error });
		}
	});
}

/** Undefined for an unknown name, a term that is still there and one whose time is over. */
async function readDeletedTerm(
	root: string,
	taxonomy: string,
	key: string,
): Promise<DeletedTerm | undefined> {
	if (!isTermKey(key) || (await exists(termPath(root, taxonomy, key)))) return undefined;
	const file = await readYaml(deletedTermPath(root, taxonomy, key), deletedTermSchema);
	if (!file || isOver(file.data.deleted, Date.now())) return undefined;
	return { taxonomy, key, data: file.data.term, ...describeNote(file.data) };
}

/** Undefined for an unknown name and a taxonomy whose time is over. */
async function readDeletedTaxonomy(
	root: string,
	handle: string,
): Promise<DeletedTaxonomy | undefined> {
	if (!isTaxonomyHandle(handle)) return undefined;
	const note = await readDeletedFolder(root, AREA, handle);
	const path = join(deletedFolder(root, AREA, handle), 'taxonomy.yaml');
	const file = note && (await readYaml(path, taxonomySchema));
	return file && { ...file.data, handle, ...note };
}

export const listDeletedTaxonomies = async (root: string) =>
	listDeleted(await listFiles(trashOf(root, AREA)), (name) => readDeletedTaxonomy(root, name));
export const listDeletedTerms = async (root: string, taxonomy: string) =>
	listDeleted(await listFiles(deletedTerms(root, taxonomy)), (name) =>
		readDeletedTerm(root, taxonomy, name.replace(/\.yaml$/, '')),
	);

/** Terms and deleted ones with their files, for a change of the blueprint. */
export async function listTermFiles(root: string, taxonomy: string) {
	const terms = await readTermsIn(taxonomyFolder(root, taxonomy), taxonomy);
	const files = terms.map(({ key, data, version }) => ({
		key,
		data,
		version,
		path: termPath(root, taxonomy, key),
		isDeleted: false,
		write: serializeTerm,
	}));
	for (const name of await listFiles(deletedTerms(root, taxonomy))) {
		const path = join(deletedTerms(root, taxonomy), name);
		const key = name.replace(/\.yaml$/, '');
		const file = isTermKey(key) && (await readYaml(path, deletedTermSchema));
		if (!file) continue;
		const { term, ...note } = file.data;
		files.push({
			key,
			data: term,
			version: file.version,
			path,
			isDeleted: true,
			write: (data) => stringify({ ...note, term: data }, { lineWidth: 0 }),
		});
	}
	return files;
}

/** The key is the same, so entries that still refer to the term show it again. */
export function restoreTerm(project: Project, handle: string, key: string): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const taxonomy = await requireTaxonomy(root, handle);
		const term = await readDeletedTerm(root, handle, key);
		if (!term) throw new TaxonomyNotFoundError('Term not found');
		const terms = await listTerms(root, handle, originOf(project));
		const errors = await findTaken(project, taxonomy, [term], terms);
		if (errors.length > 0) throw new InvalidFieldsError(errors);
		await writeFileAtomic(termPath(root, handle, key), serializeTerm(term.data));
		await rm(deletedTermPath(root, handle, key)).catch(logError);
	});
}

export function eraseTerm(root: string, handle: string, key: string): Promise<void> {
	return inWriteQueue(async () => {
		await requireTaxonomy(root, handle);
		if (!(await readDeletedTerm(root, handle, key))) {
			throw new TaxonomyNotFoundError('Term not found');
		}
		await rm(deletedTermPath(root, handle, key));
	});
}

/** With all its terms. The blueprint stays, entries keep their references. */
export function deleteTaxonomy(
	root: string,
	handle: string,
	by: string,
	guard: (taxonomy: Taxonomy) => Promise<void>,
): Promise<void> {
	return inWriteQueue(async () => {
		await guard(await requireTaxonomy(root, handle));
		await deleteFolder(root, AREA, handle, by);
	});
}

export function restoreTaxonomy(project: Project, handle: string): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const taxonomy = await readDeletedTaxonomy(root, handle);
		if (!taxonomy) throw new TaxonomyNotFoundError('Taxonomy not found');
		if (await exists(taxonomyFolder(root, handle))) {
			throw new KeyTakenError('Another taxonomy has this handle');
		}
		const terms = await readTermsIn(deletedFolder(root, AREA, handle), handle);
		const errors = await findTaken(project, taxonomy, terms, terms);
		if (errors.length > 0) throw new InvalidFieldsError(errors);
		await restoreFolder(root, AREA, handle);
	});
}

export function eraseTaxonomy(root: string, handle: string): Promise<void> {
	return inWriteQueue(async () => {
		if (!(await readDeletedTaxonomy(root, handle))) {
			throw new TaxonomyNotFoundError('Taxonomy not found');
		}
		await eraseFolder(root, AREA, handle);
	});
}

/** Finishes what was cut off and removes what is over. A file that cannot be read is left alone. */
export function cleanDeletedTaxonomies(root: string, now = Date.now()): Promise<void> {
	return inWriteQueue(async () => {
		await cleanFolders(root, AREA, now);
		for (const taxonomy of await listFiles(join(root, 'taxonomies'))) {
			if (!isTaxonomyHandle(taxonomy)) continue;
			for (const file of await listFiles(deletedTerms(root, taxonomy))) {
				const key = file.replace(/\.yaml$/, '');
				if (!isTermKey(key)) continue;
				const copy = deletedTermPath(root, taxonomy, key);
				try {
					const note = await readYaml(copy, deletedTermSchema);
					if (!note) continue;
					// A deletion that was cut off: the term is still there.
					const term = await readTerm(root, taxonomy, key);
					const isCutOff = term && isDeepStrictEqual(term.data, note.data.term);
					if (isCutOff || isOver(note.data.deleted, now)) await rm(copy);
				} catch (error) {
					logError(error);
				}
			}
		}
	});
}

export const registerDeletedTaxonomiesCleanup = (cleanup: Cleanup, { root }: Project) =>
	cleanup.daily(() => cleanDeletedTaxonomies(root));
