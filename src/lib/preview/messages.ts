/** Query parameter of a page that shows the working copy: `blog/first.en`. */
export const PREVIEW = 'snaga-preview';
/** The address of a preview that shows one more edit, by the name that the server gave it. */
export function withEdit(href: string, edit: string): string {
	const url = new URL(href, 'http://site');
	const id = url.searchParams.get(PREVIEW) ?? '';
	const [, names, sample] = /^@([^/]+)\/(.+)$/.exec(id) ?? [];
	url.searchParams.set(PREVIEW, names ? `@${names}+${edit}/${sample}` : `@${edit}/${id}`);
	return url.pathname + url.search;
}
/** Set on `<html>` by the server, and only for someone who may see the working copy. */
export const PREVIEW_MARK = 'data-snaga-preview';
/** On an element of the site: the field it shows, such as `intro` or `slides.0.image`. */
export const FIELD_MARK = 'data-snaga-field';

/** On `<body>` in the editor: its path, because comments cannot stand around it. */
export const BODY_MARK = 'data-snaga-body';

/** What changes all the time while a person looks at the page. */
export interface Gaze {
	/** The middle of the window as a part of the height of the page, from 0 to 1. */
	centre?: number | undefined;
	/** Over the page: parts of the size of the element that it is on. An empty path: the page. */
	pointer?: { path: string; x: number; y: number } | undefined;
}

/** In CSS pixels of the page, from the corner of its window. */
export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** A container without elements. A grid has cells. */
export interface Waiting {
	path: string;
	box: Box;
	cells: Box[];
}

/** An Anchor. There is nothing to see of it on the page itself. */
export interface AnchorPlace {
	path: string;
	/** Empty until the person has given it. */
	id: string;
	/** From the top of the window. */
	y: number;
}

/** From the page to the editor. */
export type FromPage =
	/** `ok`: the page is there, not an error in its place. */
	| { type: 'ready' | 'refreshed'; ok: boolean }
	/** Undefined: something that is no field and no element of a page. */
	| { type: 'select'; path: string | undefined }
	/** A double click on what is chosen already. `text`: the words under the pointer. */
	| { type: 'open'; path: string; text: string }
	/** `isMeasuring`: Alt is held, so distances are asked for. */
	| {
			type: 'view';
			top: number;
			selected: Box[];
			hovered: Box[];
			/** Where the elements of `mark` are. */
			marked: { path: string; box: Box }[];
			/** On the canvas: containers with nothing in them yet. */
			empty: Waiting[];
			/** Those in the window, from the top. */
			anchors: AnchorPlace[];
			isMeasuring: boolean;
	  }
	/** Where the person looks and points, for the others. Apart from `view`: nothing is drawn by it. */
	| { type: 'gaze'; width: number; gaze: Gaze }
	/** The text of `write` can be edited on the page now. False: it is not found there. */
	| { type: 'writing'; ok: boolean }
	| { type: 'typed'; text: string }
	/** The person has finished typing on the page. */
	| { type: 'written' }
	/** The elements at the place of `point`, the innermost first. */
	| { type: 'over'; levels: Level[] }
	/** Ctrl or Cmd with the wheel. */
	| { type: 'zoom'; delta: number }
	| ({ type: 'key'; isUp: boolean } & PageKey);
export interface Level {
	path: string;
	box: Box;
	/** The direction in which it stands next to its neighbours. */
	axis: 'x' | 'y';
	/** How far along it the pointer is, from 0 to 1. */
	part: number;
}
export interface PageKey {
	key: string;
	code: string;
	ctrl: boolean;
	meta: boolean;
	shift: boolean;
}

/** From the editor to the page. */
export type ToPage =
	/** Shows the newest working copy, at another address if it has changed. */
	| { type: 'refresh'; href: string }
	| { type: 'select'; path: string | undefined; scroll: boolean }
	/**
	 * `interactive`: links and buttons of the site work. `pick`: on the canvas a click chooses the
	 * outer element first, or at once the one under the pointer.
	 */
	| { type: 'mode'; interactive: boolean; top: number; pick: Pick | undefined }
	/**
	 * Opens the text of a field or of an element for typing, if the page shows it as it is. `tags`:
	 * of the blocks of a formatted text, which the editor puts there itself.
	 */
	| { type: 'write'; path: string; text: string; isLong: boolean; tags?: string[] }
	/** The end of `write`. */
	| { type: 'stop' }
	| { type: 'scroll'; by: number }
	/** Scrolls to the place that `centre` of a gaze is about. */
	| { type: 'look'; centre: number }
	/** Something is dragged over the page here. */
	| { type: 'point'; x: number; y: number }
	/** Elements that this person does not want to see. Visitors see them. */
	| { type: 'hide'; paths: string[] }
	/** Collection Lists that show their Empty slot in the place of the cards. */
	| { type: 'empty'; paths: string[] }
	/**
	 * Elements and fields whose places the editor wants to know all the time. An empty path: the
	 * whole page.
	 */
	| { type: 'mark'; paths: string[] }
	/** Shows a part of an element as if it were in the state. `mark`: its class in the editor. */
	| { type: 'force'; forced: Forced | undefined }
	/** Shows the component of the section Components as if it was in these states. */
	| { type: 'states'; states: DemoState[] };
export type DemoState = 'hover' | 'focus';
export interface Forced {
	mark: string;
	state: string;
}
export type Pick = 'outer' | 'inner';
/** Around the component that the section Components shows. */
export const DEMO_MARK = 'data-snaga-demo';
/** On what `hide` has hidden. */
export const HIDDEN_MARK = 'data-snaga-hidden';
/** On a container that waits for its first element. */
export const EMPTY_MARK = 'data-snaga-empty';
/** On the place of a formatted text while the editor is in it. */
export const WRITING_MARK = 'data-snaga-writing';
/** Around an element of a page: `<!--snaga:editor.hero-->` and `<!--/snaga:editor.hero-->`. */
export const ELEMENT_MARK = /^(\/?)snaga:(.+)$/;

/** Other scripts of the site can send messages too. */
interface Envelope<T> {
	snaga: T;
}
export const send = <T extends FromPage | ToPage>(to: Window, message: T) =>
	to.postMessage({ snaga: message } satisfies Envelope<T>, location.origin);

export function receive<T extends FromPage | ToPage>(
	{ origin, source, data }: MessageEvent<Partial<Envelope<T>> | null>,
	from: Window | null | undefined,
): T | undefined {
	return origin === location.origin && source === from && typeof data === 'object'
		? data?.snaga
		: undefined;
}
