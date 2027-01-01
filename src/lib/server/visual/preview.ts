import { PAGES } from '../../admin-path.ts';
import { PREVIEW } from '../../preview/messages.ts';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections } from '../storage/collections.ts';
import { listVersionsOf, originOf } from '../content/entry-files.ts';
import type { Entry, EntryData, EntryRef, Project } from '../content/entry-types.ts';
import { readAddresses } from '../content/addresses.ts';
import { showLive, type LiveEntry } from '../content/live-entries.ts';
import { GLOBAL_SETS, loadSet, readSet, type SetKind } from '../globals/globals.ts';
import { isEditor } from '../templates/leases.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { isDemoId, readDemo } from './demos.ts';
import { createKept } from './kept.ts';
import { previewAt, type Edit, type PreviewRequest } from './preview-request.ts';
import { STYLES } from '../styles/shared-styles.ts';
import { SECTIONS_KIND, TEMPLATES_KIND } from '../templates/templates.ts';
import { originOnly, withoutBases } from '../content/translations.ts';
import { valuesOf, type WorkingCopies } from './working-copies.ts';

/** The working copy of an entry as the site would show it. */
export interface PreviewedEntry {
	entry: LiveEntry;
	/** Where it would be. Undefined while it has no slug, or a page above it has none. */
	address: string | undefined;
}
/** `GET …/entries/<key>/preview`. */
export interface PreviewAddress {
	href: string | undefined;
}

const idOf = ({ collection, key, locale }: EntryRef) => `${collection}/${key}.${locale}`;
export const previewHref = ({ entry, address }: PreviewedEntry): string | undefined =>
	address && previewAt(address, idOf(entry));

/** `event.url` hides its query while a page is prerendered, so this takes the request. */
export const previewIdIn = (request: { url: string }) =>
	new URL(request.url).searchParams.get(PREVIEW) ?? undefined;

/**
 * What people edit now, before it is saved: the page of the site asks for it a moment later. By person
 * and by the name of the edit.
 */
const edited = createKept<EntryData>();
const kinds = () => [TEMPLATES_KIND, SECTIONS_KIND, GLOBAL_SETS, MENUS_KIND];
const EDITS_ID = /^@([\w.+-]+)\/(.+)$/;
const keyOf = ({ root }: Project, userId: string, { area, handle, part }: Omit<Edit, 'data'>) =>
	JSON.stringify([root, userId, area, handle, part]);

/** Keeps the edit for previews of this person. The caller has checked it. Returns its name. */
export function keepEdit(project: Project, userId: string, edit: Edit): string {
	edited.keep(keyOf(project, userId, edit), edit.data);
	return `${edit.area}.${edit.handle}.${edit.part}`;
}

/** Shared styles that people try out, by person. Only those that they edit at this moment count. */
const trials = new Map<string, Map<string, EntryData>>();
/** `name`: `<kind>/<handle>`. Without `data` the trial is over. The caller has checked it. */
export function keepTrial(
	{ root }: Project,
	userId: string,
	name: string,
	data: EntryData | undefined,
) {
	const key = JSON.stringify([root, userId]);
	const mine = trials.get(key) ?? new Map<string, EntryData>();
	mine.delete(name);
	if (data) mine.set(name, data);
	for (const one of mine.keys()) {
		if (!isEditor(root, STYLES, one, userId)) mine.delete(one);
	}
	if (mine.size > 0) trials.set(key, mine);
	else trials.delete(key);
}
export const trialsOf = ({ root }: Project, userId: string): ReadonlyMap<string, EntryData> =>
	new Map(
		[...(trials.get(JSON.stringify([root, userId])) ?? [])].filter(([name]) =>
			isEditor(root, STYLES, name, userId),
		),
	);

/** Keeps the edit and says where the sample shows it. The caller has checked the sample. */
export async function previewEdit(
	project: Project,
	copies: WorkingCopies,
	access: Access,
	userId: string,
	sample: EntryRef,
	edit: Edit,
): Promise<{ href: string | undefined; data: Record<string, unknown> } | undefined> {
	const found = await readPreview(project, copies, access, idOf(sample));
	if (!found) return undefined;
	const id = `@${keepEdit(project, userId, edit)}/${idOf(sample)}`;
	return { href: found.address && previewAt(found.address, id), data: found.entry.data };
}

/** What a preview shows: an entry, one component, or edits of what pages share with an entry as an example. */
export async function readShown(
	project: Project,
	copies: WorkingCopies,
	access: Access,
	userId: string,
	id: string,
): Promise<Pick<PreviewRequest, 'entry' | 'edits' | 'demo'> | undefined> {
	if (isDemoId(id)) return readDemo(project, access, userId, id);
	const [, names, sample] = EDITS_ID.exec(id) ?? [];
	const found = await readPreview(project, copies, access, sample ?? id);
	if (!found) return undefined;
	const edits: Edit[] = [];
	for (const name of names?.split('+') ?? []) {
		const [area, handle, part, ...rest] = name.split('.');
		const kind = kinds().find((one) => one.area === area);
		if (!kind || !handle || !part || rest.length > 0) return undefined;
		if (!can(access, 'view', `@${kind.area}`, '')) return undefined;
		// After a restart of the server there is only what is saved.
		const data =
			edited.get(keyOf(project, userId, { area: kind.area, handle, part })) ??
			(await savedEdit(project, kind, handle, part));
		if (!data) return undefined;
		edits.push({ area: kind.area, handle, part, data });
	}
	return { entry: found.entry, edits };
}
async function savedEdit({ root }: Project, kind: SetKind, handle: string, part: string) {
	// The names come from an address.
	if (!(await readSet(root, kind, handle)) || !/^[a-z][a-zA-Z0-9_-]*$/.test(part)) return undefined;
	const versions = await loadSet(root, kind, handle, part);
	return (versions?.draft ?? versions?.live)?.data;
}

/** Undefined for everything that the person may not see, as for what does not exist. */
export async function readPreview(
	project: Project,
	copies: WorkingCopies,
	access: Access,
	id: string,
): Promise<PreviewedEntry | undefined> {
	const [, collection, key, locale] = /^([^/]+)\/([a-z0-9-]+)\.([a-zA-Z-]+)$/.exec(id) ?? [];
	if (!collection || !key || !locale) return undefined;
	const ref = { collection, key, locale };
	return showValues(project, access, ref, async () => {
		const { copy, release } = await copies.acquire(project, ref);
		const values = valuesOf(copy);
		release();
		return values;
	});
}

/** The same for what is saved: edits that people have not saved yet stay between them. */
export const readSaved = (project: Project, access: Access, ref: EntryRef) =>
	showValues(project, access, ref, async (version) => {
		const saved = (version?.draft ?? version?.live)?.data;
		return saved && withoutBases(saved);
	});

async function showValues(
	project: Project,
	access: Access,
	ref: EntryRef,
	read: (version: Entry | undefined) => Promise<EntryData | undefined>,
): Promise<PreviewedEntry | undefined> {
	const { root, config } = project;
	const { key, locale } = ref;
	const collection = (await listCollections(root)).find((one) => one.handle === ref.collection);
	if (!collection || !config.sites.some((site) => site.locale === locale)) return undefined;
	const mayView = (locale: string) => can(access, 'view', collection.handle, locale);
	if (!mayView(locale)) return undefined;
	const versions = await listVersionsOf(root, ref);
	// A missing translation can be opened, but only by someone who can see the entry elsewhere.
	if (!versions.some((one) => mayView(one.locale))) return undefined;
	const values = await read(versions.find((one) => one.locale === locale));
	if (!values) return undefined;

	const originLocale = originOf(project);
	const origin = versions.find((one) => one.locale === originLocale);
	const source = origin?.live ?? (mayView(originLocale) ? origin?.draft : undefined);
	const locked = originOnly(await readBlueprint(root, collection));
	const shown = showLive(
		values,
		locale === originLocale ? undefined : { data: source?.data },
		locked,
	);
	const slug = typeof values.slug === 'string' ? values.slug : undefined;
	// A page needs the pages above it for its address, another entry only its own locales.
	const near = collection.handle === PAGES ? undefined : versions;
	return {
		entry: { ...ref, ...shown },
		address: (await readAddresses(project, collection, undefined, near)).planned(ref, slug),
	};
}
