import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { Arrangement } from '../../arrangement.ts';
import { isSource, type Source } from '../../bindings.ts';
import {
	compositionProblem,
	elementAt,
	elementsIn,
	labelOfPath,
	own as ownValue,
	partsOf,
	readPath,
	type CompositionNode,
} from '../../composition.ts';
import { same, type Values } from '../../merge.ts';
import { isEmpty } from '../../is-empty.ts';
import { ownElements } from '../../translated-page.ts';
import { groupOfProperty } from '../../style-properties.ts';
import { encodeUpdate } from '../../shared-text.ts';
import { isBreakpoint, isState, type Breakpoint, type State } from '../../styles.ts';
import { isStyleHandle } from '../../theme.ts';
import * as Y from 'yjs';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import type { EntryVersions } from '../content/content-types.ts';
import { originOf } from '../content/entry-files.ts';
import type { Entry, EntryRef, Project } from '../content/entry-types.ts';
import { apiError, notFound, readBody } from '../responses.ts';
import {
	CopyChangedError,
	valuesOf,
	type Client,
	type CopyEvent,
	type Deed,
	type EditResult,
	type Guard,
	type WorkingCopies,
	type WorkingCopy,
} from './working-copies.ts';
import type { Look } from './working-copies-types.ts';
import { isDemoMode } from '../demo-mode/demo-mode.ts';
import { errorLog } from '../log.ts';
import type {
	ActivityAnswer,
	CopyEdit,
	CopyGaze,
	CopyPerson,
	CopySaved,
	CopyState,
	EditAnswer,
	InsideAnswer,
} from './copy-types.ts';

const logError = errorLog('Editor');

const handle = z.string().max(200);
const values = z.record(handle, z.unknown());
const id = z.string().max(64);
const place = z.strictObject({
	parent: id.optional(),
	slot: z.string().max(100),
	before: id.optional(),
});
const styleValue = z.union([
	z.string().min(1).max(1000),
	z.array(z.strictObject({ asset: z.string().max(100) })).length(1),
]);
const operation = z.discriminatedUnion('do', [
	z.strictObject({
		do: z.literal('insert'),
		node: z.custom<CompositionNode>((node) => compositionProblem([node]) === undefined),
		to: place,
	}),
	z.strictObject({ do: z.literal('move'), id, to: place }),
	z.strictObject({ do: z.literal('remove'), id }),
	z.strictObject({ do: z.literal('name'), id, name: z.string().max(100) }),
	z.strictObject({ do: z.literal('lock'), id, locked: z.boolean() }),
	z.strictObject({
		do: z.literal('bind'),
		id,
		prop: z.string().max(100),
		source: z.custom<Source>(isSource).optional(),
		value: z.unknown().optional(),
	}),
	z.strictObject({
		do: z.literal('style'),
		id,
		part: z.string().max(100),
		breakpoint: z.custom<Breakpoint>((name) => typeof name === 'string' && isBreakpoint(name)),
		state: z.custom<State>((name) => typeof name === 'string' && isState(name)),
		values: z.record(z.string().max(100), styleValue.nullable()),
	}),
	z.strictObject({
		do: z.literal('classes'),
		id,
		part: z.string().max(100),
		classes: z.array(z.string().refine(isStyleHandle)).max(50),
	}),
	z.strictObject({
		do: z.literal('remap'),
		id,
		component: z.string().max(100),
		props: z.record(z.string().max(100), z.string().max(100)),
	}),
]);
const editSchema = z.strictObject({
	id: z.string(),
	client: z.string(),
	texts: z.array(z.strictObject({ handle, update: z.base64() })).default([]),
	values: z.array(z.strictObject({ handle, value: z.unknown(), was: z.unknown() })).default([]),
	origins: values.default({}),
	keep: values.default({}),
	unkeep: z.array(handle).default([]),
	arrangements: z
		.array(z.strictObject({ id, field: handle, operations: z.array(operation).min(1).max(1000) }))
		.max(100)
		.default([]),
});
const part = z.number().min(0).max(1);
const presenceSchema = z.strictObject({
	client: z.string(),
	look: z.strictObject({
		view: z.enum(['form', 'split', 'visual']),
		selected: handle.optional(),
		editing: handle.optional(),
		moving: handle.optional(),
		width: z.number().int().min(1).max(100_000).optional(),
		following: id.optional(),
	}),
	gaze: z.strictObject({
		centre: part.optional(),
		pointer: z.strictObject({ path: handle, x: part, y: part }).optional(),
	}),
});
const clientSchema = z.strictObject({ client: z.string() });
const replaceSchema = z.strictObject({
	client: z.string(),
	rev: z.number(),
	/** For `resolve-copy`: fields that take the version from the disk. */
	take: z.array(handle).default([]),
	/** For `restore-copy`. */
	to: z.enum(['draft', 'live']).default('draft'),
});

export const copyActions = [
	'live',
	'presence',
	'activity',
	'inside',
	'save-copy',
	'resolve-copy',
	'restore-copy',
];

const BEAT = 15_000;
/** An open connection would hold a stopping server for half a minute. */
const connections = new Set<Client>();
let stopping = false;
let listens = false;
function endOnStop() {
	if (listens) return;
	listens = true;
	for (const signal of ['SIGTERM', 'SIGINT'] as const) {
		// Without a server that stops by itself, a listener would only cancel the first Ctrl+C.
		if (process.listenerCount(signal) === 0) continue;
		process.once(signal, () => {
			stopping = true;
			for (const client of connections) client.end();
		});
	}
}

interface Context {
	project: Project;
	copies: WorkingCopies;
	request: Request;
	ref: EntryRef;
	query: URLSearchParams;
	user: { id: string; name: string };
	/** Rights of the person at this moment. Undefined after the session has ended. */
	recheck: () => Promise<Access | undefined>;
	/** The rights to edit are checked by the caller. */
	access: Access;
	versionsOf: (
		access: Access,
		entry: Entry | undefined,
		...related: unknown[]
	) => Promise<EntryVersions>;
	/** Why the person cannot choose what is in `sent`. */
	refuseLinks: (sent: Values[], known: Values) => Promise<Response | undefined>;
	/** `guard` keeps the structure of the page from those who may edit only its content. */
	rules: () => Promise<{
		guard: Guard;
		/** For a translation, the values that it is made from. */
		origin: Values | undefined;
	}>;
}

const sees = (access: Access, { collection, locale }: EntryRef) =>
	can(access, 'view', collection, locale);

/** The others in the entry, in the locales that `access` opens. */
const othersOf = (copies: WorkingCopies, ref: EntryRef, client: Client, access: Access) =>
	copies.peopleOn(ref).filter((one) => one.client !== client && sees(access, one.copy.ref));
/** For everyone in the entry, in any locale. A slow connection gets only the latest list. */
function castOnce(
	copies: WorkingCopies,
	ref: EntryRef,
	name: 'people' | 'gazes',
	make: (others: ReturnType<typeof othersOf>, client: Client) => object[],
	except?: Client,
) {
	for (const { client } of copies.peopleOn(ref)) {
		if (client === except || client.waiting.has(name)) continue;
		client.waiting.add(name);
		client.send((access) => {
			client.waiting.delete(name);
			return [name, make(othersOf(copies, ref, client, access), client)];
		});
	}
}
/** Tells everyone who else is there. */
function castPeople(copies: WorkingCopies, ref: EntryRef, except?: Client) {
	castOnce(
		copies,
		ref,
		'people',
		(others, me) =>
			others.map(({ client: { id, user, look }, copy }): CopyPerson => {
				// Someone in a closed locale must not be given away by those who follow them.
				const isKnown = [me, ...others.map(({ client }) => client)].some(
					(one) => one.user.id === look.following,
				);
				const { following, ...rest } = look;
				return {
					...user,
					client: id,
					locale: copy.ref.locale,
					...rest,
					...(isKnown && { following }),
				};
			}),
		except,
	);
}
const castGazes = (copies: WorkingCopies, ref: EntryRef, except?: Client) =>
	castOnce(
		copies,
		ref,
		'gazes',
		(others) => others.map(({ client }): CopyGaze => ({ client: client.id, ...client.gaze })),
		except,
	);

async function takePresence({ copies, request, ref, user, access }: Context): Promise<Response> {
	const body = await readBody(request, presenceSchema);
	if (body.response) return body.response;
	const { client: id, look, gaze } = body.data;
	const clients = copies.opened(ref)?.clients ?? [];
	const me = [...clients].find((one) => one.id === id && one.user.id === user.id);
	// The connection comes back in a moment, and the form tells everything again.
	if (!me) return json({});
	const next: Look = { ...look };
	if (!can(access, 'edit', ref.collection, ref.locale)) {
		delete next.editing;
		delete next.moving;
	}
	const isMoved = !same(me.look, next);
	const isTurned = !same(me.gaze, gaze);
	me.look = next;
	me.gaze = gaze;
	if (isMoved) castPeople(copies, ref, me);
	if (isTurned) castGazes(copies, ref, me);
	return json({});
}

/** What an edit was, in words for the others. `pages`: where an element may still be found. */
function deedsOf(
	copy: WorkingCopy,
	written: string[],
	arrangements: Arrangement[],
	{ changes }: EditResult,
	pages: (Values | undefined)[],
): Deed[] {
	const labelAt = (path: string) => {
		const { field: name, id } = partsOf(path);
		const field = copy.fields.find((one) => one.handle === name);
		if (!field) return name;
		const place = pages.find((values) => id !== undefined && elementAt(values?.[name], id));
		return labelOfPath(field, place?.[name], path);
	};
	const arranged = arrangements.flatMap(({ id, field }) =>
		(ownValue(changes, id) ?? []).map((change): Deed => {
			const path = `${field}.${change.id}`;
			const about = (kind: Deed['kind'], at = path): Deed => ({
				kind,
				path: at,
				label: labelAt(at),
			});
			if ('trait' in change) {
				if (change.trait === 'name') return about('renamed');
				return about(change.after ? 'locked' : 'unlocked');
			}
			if ('prop' in change) return about('changed', `${path}.${change.prop}`);
			if ('style' in change) {
				const groups = new Set(Object.keys(change.after).map(groupOfProperty));
				const names = [labelAt(path), [...groups].filter(Boolean).join(', ')];
				return { kind: 'styled', path, label: names.filter(Boolean).join(' · ') };
			}
			if ('part' in change) return about('styled');
			if ('props' in change) return about('changed');
			return about(!change.before ? 'added' : change.after ? 'moved' : 'removed');
		}),
	);
	return [
		...written.map((path): Deed => ({ kind: 'changed', path, label: labelAt(path) })),
		...arranged,
	];
}

async function stateOf(
	{ versionsOf }: Pick<Context, 'versionsOf'>,
	copy: WorkingCopy,
	access: Access,
): Promise<CopyState> {
	const { id, rev, changed, entry, newer, texts, values, keep, ref } = copy;
	const states = [...texts].map(([name, { kind, doc }]) => [
		name,
		{ kind, state: encodeUpdate(Y.encodeStateAsUpdate(doc)) },
	]);
	const state = {
		id,
		rev,
		changed,
		texts: Object.fromEntries(states),
		values: { ...values },
		keep: { ...keep },
		mayEdit: can(access, 'edit', ref.collection, ref.locale),
	};
	// The names of what only the working copy has.
	const stored = await versionsOf(access, entry, state.values);
	return { ...state, stored, newer: newer && (await versionsOf(access, newer)) };
}

/** Everyone gets the copy as a whole: it is based on other files now. */
export function castState(context: Pick<Context, 'versionsOf'>, copy: WorkingCopy, except = '') {
	for (const client of copy.clients) {
		if (client.id === except) continue;
		client.send(async (access) => ['state', await stateOf(context, copy, access)]);
	}
}

export async function handleCopyApi(context: Context, action: string): Promise<Response> {
	const { project, copies, request, ref, access, user, versionsOf } = context;
	if (action === 'live' && request.method === 'GET') return connect(context);
	if (action === 'presence' && request.method === 'POST') return takePresence(context);
	if (action === 'activity' && request.method === 'GET') {
		const activity = copies
			.activityOn(ref)
			.filter(({ locale }) => sees(access, { ...ref, locale }))
			.reverse();
		return json({ activity } satisfies ActivityAnswer);
	}
	if (action === 'inside' && request.method === 'GET') return json(await insideOf(context));
	if (request.method !== 'POST') return notFound();
	const { copy, release, save, refresh } = await copies.acquire(project, ref);
	const state = async () => json(await stateOf(context, copy, access));
	const changed = async () =>
		apiError(409, 'copy-changed', 'The entry changed while you were editing', {
			state: await stateOf(context, copy, access),
		});
	try {
		if (action === 'live') {
			const body = await readBody(request, editSchema);
			if (body.response) return body.response;
			const { id, client, ...edits } = body.data;
			const { texts, values, keep, unkeep, origins, arrangements } = edits;
			if (
				[texts, values, Object.keys(keep), unkeep, arrangements].every(({ length }) => length === 0)
			) {
				return json({
					rev: copy.rev,
					conflicts: {},
					gone: [],
					fields: {},
					changes: {},
					refused: {},
				} satisfies EditAnswer);
			}
			const sent = Object.fromEntries(values.map((one) => [one.handle, one.value]));
			const added = arrangements.flatMap(({ operations }) =>
				operations.flatMap((one): Values[] =>
					one.do === 'insert'
						? [{ [one.node.id]: [one.node] }]
						: one.do === 'bind'
							? [{ [one.prop]: one.value, bind: { [one.prop]: one.source } }]
							: one.do === 'style'
								? [one.values]
								: [],
				),
			);
			const closed = await context.refuseLinks([sent, origins, keep, ...added], valuesOf(copy));
			if (closed) return closed;
			const { guard, origin } = await context.rules();
			if (copy.gone) return notFound();
			if (id !== copy.id) return changed();
			const before = valuesOf(copy);
			let result: EditResult;
			try {
				result = copies.edit(project, copy, edits, guard, origin);
			} catch (error) {
				if (error instanceof CopyChangedError) return changed();
				throw error;
			}
			const { conflicts, gone, changes, refused } = result;
			const now = valuesOf(copy);
			const written = [...texts, ...values]
				.map((one) => one.handle)
				.filter((name) => !conflicts.includes(name) && !gone.includes(name));
			for (const deed of deedsOf(copy, written, arrangements, result, [now, before, origin])) {
				copies.note(ref, user, deed);
			}
			const pages = Object.fromEntries(result.fields.map((name) => [name, now[name] ?? null]));
			const accepted = {
				...Object.fromEntries(
					Object.entries(sent).filter(
						([name]) => !conflicts.includes(name) && !gone.includes(name),
					),
				),
				...pages,
			};
			const edit = { rev: copy.rev, changed: copy.changed, texts, values: accepted };
			const keeps = { ...copy.keep };
			for (const other of copy.clients) {
				if (other.id === client && other.user.id === user.id) continue;
				other.send(async (access) => {
					const hasNames = Object.values(accepted).some((one) => typeof one === 'object' && one);
					const names = hasNames ? await versionsOf(access, undefined, accepted) : undefined;
					return ['edit', { ...edit, keep: keeps, names, by: user } satisfies CopyEdit];
				});
			}
			return json({
				rev: copy.rev,
				conflicts: Object.fromEntries(conflicts.map((name) => [name, readPath(now, name) ?? null])),
				gone,
				fields: pages,
				changes,
				refused,
			} satisfies EditAnswer);
		}
		if (action === 'save-copy') {
			const body = await readBody(request, clientSchema);
			if (body.response) return body.response;
			const before = copy.entry;
			const isSaved = await save();
			castState(context, copy, body.data.client);
			if (!isSaved) return await changed();
			if (copy.entry !== before) {
				copies.note(ref, user, { kind: 'saved' });
				for (const other of copy.clients) {
					if (other.id === body.data.client) continue;
					other.send(() => ['saved', { name: user.name } satisfies CopySaved]);
				}
			}
			return await state();
		}
		const body = await readBody(request, replaceSchema);
		if (body.response) return body.response;
		const { guard } = await context.rules();
		if (await refresh()) castState(context, copy);
		const { rev, take, to } = body.data;
		const resolves = action === 'resolve-copy';
		// The person decided about what they saw, not about later edits of others.
		if (copy.rev !== rev || (copy.newer !== undefined) !== resolves) return await changed();
		// Both sides of a choice are there already, so it makes no new structure.
		if (resolves) copies.resolve(copy, take);
		else copies.restore(project, copy, to, guard);
		copies.note(ref, user, { kind: resolves ? 'resolved' : 'restored' });
		castState(context, copy, body.data.client);
		return await state();
	} finally {
		release();
	}
}

/** Translations of the element and of those inside it, which nobody sees any more without it. */
async function insideOf({ project, copies, ref, query, access }: Context): Promise<InsideAnswer> {
	const { field, id } = partsOf(query.get('path') ?? '');
	const origin = originOf(project);
	if (ref.locale !== origin) return { translations: [] };
	const read = async (locale: string) => {
		const { copy, release } = await copies.acquire(project, { ...ref, locale });
		release();
		return valuesOf(copy)[field];
	};
	const node = elementAt(await read(origin), id)?.node;
	const translations: InsideAnswer['translations'] = [];
	for (const { locale } of project.config.sites) {
		if (!node || locale === origin || !sees(access, { ...ref, locale })) continue;
		const theirs = await read(locale);
		const own = ownElements(theirs);
		const fields = elementsIn([node]).reduce((sum, { node: { id, props = {} } }) => {
			const translated = Object.entries(ownValue(own, id)?.props ?? {});
			return (
				sum +
				translated.filter(([name, value]) => !isEmpty(value) && !same(value, props[name])).length
			);
		}, 0);
		if (fields > 0) translations.push({ locale, fields });
	}
	return { translations };
}

const STREAM = {
	'content-type': 'text/event-stream',
	'cache-control': 'no-store',
	// Nginx collects answers otherwise.
	'x-accel-buffering': 'no',
};
const eventText = ([name, data]: CopyEvent) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

/** A browser does not tell the page the status of a stream, so the reason comes as an event. */
export const refuseStream = (message: string) =>
	new Response(eventText(['refused', { message }]), { headers: STREAM });

/** Nobody edits in a demo, so its visitors need no connection and do not see each other. */
async function showOnce(context: Context): Promise<Response> {
	const { copy, release, refresh } = await context.copies.acquire(context.project, context.ref);
	try {
		await refresh();
		const state = await stateOf(context, copy, context.access);
		return new Response(eventText(['once', {}]) + eventText(['state', state]), { headers: STREAM });
	} finally {
		release();
	}
}

async function connect(context: Context): Promise<Response> {
	const { project, copies, ref, user, query } = context;
	const id = query.get('client');
	if (!id) return notFound();
	if (isDemoMode()) return showOnce(context);
	if (stopping) {
		return new Response(null, { status: 503, headers: { connection: 'close' } });
	}
	endOnStop();
	const { copy, release, refresh } = await copies.acquire(project, ref);
	const encoder = new TextEncoder();
	let output: ReadableStreamDefaultController<Uint8Array>;
	let beat: NodeJS.Timeout | undefined;
	let queue: Promise<unknown> = Promise.resolve();
	let isOpen = true;
	const leave = () => {
		if (!isOpen) return;
		isOpen = false;
		clearInterval(beat);
		connections.delete(client);
		copy.clients.delete(client);
		release();
		castPeople(copies, ref);
	};
	const close = () => {
		if (!isOpen) return;
		leave();
		output.close();
	};
	const write = (text: string) => output.enqueue(encoder.encode(text));
	/** The rights can go at any moment, so they are checked for each message. */
	const inTurn = (work: (access: Access) => Promise<void> | void) => {
		queue = queue
			.then(async () => {
				if (!isOpen) return;
				const access = await context.recheck();
				if (!access || !sees(access, ref)) close();
				else await work(access);
			})
			.catch((error: unknown) => {
				logError(error);
				// The browser connects again and gets everything anew.
				close();
			});
	};
	const client: Client = {
		id,
		user,
		look: { view: 'form' },
		gaze: {},
		waiting: new Set(),
		send: (make) =>
			inTurn(async (access) => {
				const event = await make(access);
				if (isOpen) write(eventText(event));
			}),
		end: () => (stopping ? close() : void queue.then(close)),
	};
	const stream = new ReadableStream<Uint8Array>({
		async start(controller) {
			output = controller;
			// A proxy may hold an answer without a first byte.
			write(':\n\n');
			// The same form came back before the server noticed that its connection was lost.
			for (const old of copy.clients) if (old.id === id && old.user.id === user.id) old.end();
			connections.add(client);
			copy.clients.add(client);
			copies.note(ref, user, { kind: 'joined' });
			if (await refresh().catch(() => false)) castState(context, copy, id);
			client.send(async (access) => ['state', await stateOf(context, copy, access)]);
			castPeople(copies, ref);
			castGazes(copies, ref);
			beat = setInterval(() => {
				inTurn(async () => {
					if (await refresh()) castState(context, copy);
					if (isOpen) write(':\n\n');
				});
			}, BEAT);
			beat.unref();
			if (!isOpen) clearInterval(beat);
		},
		cancel: leave,
	});
	return new Response(stream, { headers: STREAM });
}
