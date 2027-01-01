import { AsyncLocalStorage } from 'node:async_hooks';
import type { CompositionNode } from '../../composition.ts';
import { pathOf } from '../../sites.ts';
import { PREVIEW } from '../../preview/messages.ts';
import type { EntryData, EntryRef } from '../content/entry-types.ts';
import type { LiveEntry } from '../content/live-entries.ts';
import type { SetKind } from '../globals/globals.ts';

/** Something that many pages share, as a person edits it now. */
export interface Edit {
	area: SetKind['area'];
	handle: string;
	/** A variant or a locale. */
	part: string;
	data: EntryData;
}
export interface PreviewRequest {
	id: string;
	/** Of the page that is asked for. */
	pathname: string;
	entry: LiveEntry;
	/** With them the entry is only an example of where they are shown. */
	edits: Edit[];
	/** One component with trial values, in the place of the elements of the entry. */
	demo?: CompositionNode[] | undefined;
	/** Whether the person may know what global sets say. */
	seesGlobals: boolean;
	/**
	 * Shared styles that the person tries out, by `<kind>/<handle>`, over the drafts. Undefined: they
	 * may not see any drafts of styles, so they get what is live.
	 */
	styles?: ReadonlyMap<string, EntryData> | undefined;
	/** For a client with a link: the saved draft as visitors will see it, without marks for the editor. */
	isShared?: boolean;
	/** Pictures of an old site that an import entry has, by their stand-in name. Only for its preview. */
	remote?: ReadonlyMap<string, string> | undefined;
}
/** Set only while the site answers someone who may see the working copy. */
const requests = new AsyncLocalStorage<PreviewRequest>();

export const inPreview = <T>(request: PreviewRequest, answer: () => T): T =>
	requests.run(request, answer);

const quiet = new AsyncLocalStorage<true>();
/** For any request that names a preview, also when the person may not see it or it is over. */
export const withoutScripts = <T>(answer: () => T): T => quiet.run(true, answer);
export const hasNoScripts = (): boolean => quiet.getStore() === true;

/** Whether the answer is for the editor. Nobody else ever gets `true`. */
export function isPreview(): boolean {
	const request = requests.getStore();
	return request !== undefined && !request.isShared;
}

/** What the page of this request is about, if it is a preview. */
export function previewedAt(pathname: string): LiveEntry | undefined {
	const request = requests.getStore();
	return request?.pathname === pathname ? request.entry : undefined;
}

/** Name of the preview that the site answers, also for a client with a link. */
export const previewId = (): string | undefined => requests.getStore()?.id;

export function isPreviewed({ collection, key, locale }: EntryRef): boolean {
	const entry = requests.getStore()?.entry;
	return entry?.collection === collection && entry.key === key && entry.locale === locale;
}
/** The edit of this area that the preview shows, of one thing if it is named. */
export const editedIn = (area: Edit['area'], handle?: string): Edit | undefined =>
	requests
		.getStore()
		?.edits.find((one) => one.area === area && (handle === undefined || one.handle === handle));

export const styledIn = (): PreviewRequest['styles'] => requests.getStore()?.styles;

/** Pictures of an old site that the preview of an import entry shows, by stand-in name. */
export const remoteIn = (): PreviewRequest['remote'] => requests.getStore()?.remote;

/** What the preview shows instead of a page, see `demos.ts`. */
export const demoIn = (): PreviewRequest['demo'] => requests.getStore()?.demo;

/** Elements of a template or of a section, if the preview is about its layout. */
export const nodesIn = ({ data }: Edit) => (data.editor ?? []) as CompositionNode[];

/**
 * A draft can take a value from a global set that the person has no right to. Visitors see only what
 * is published, so for them nothing is closed.
 */
export const hidesGlobals = (): boolean => requests.getStore()?.seesGlobals === false;

/** A file may be on no live page yet, so its address says which entry it is shown in. */
export function withPreview(address: string): string {
	const request = requests.getStore();
	return request ? previewAt(address, request.id) : address;
}
/** Always on the domain of the CMS: nobody is signed in on another one. */
export const previewAt = (address: string, id: string) =>
	`${pathOf(address)}?${new URLSearchParams({ [PREVIEW]: id })}`;
