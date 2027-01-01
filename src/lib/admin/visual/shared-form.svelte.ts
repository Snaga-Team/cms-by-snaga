import type { DraftAddress } from '../../api-routes.ts';
import { toast } from 'svelte-sonner';
import type { Operation } from '../../arrangement.ts';
import {
	elementAt,
	labelOfNode,
	nodeAt,
	own,
	partsOf,
	readPath,
	writePath,
	type CompositionNode,
} from '../../composition.ts';
import { same, type Values } from '../../merge.ts';
import type { EntryVersions } from '../../server/content/content-types.ts';
import type { Gaze } from '../../preview/messages.ts';
import type { Look } from '../../server/visual/working-copies-types.ts';
import type {
	ActivityAnswer,
	CopyEdit,
	CopyState,
	EditAnswer,
	InsideAnswer,
} from '../../server/visual/copy-types.ts';
import { historyKey } from '../history-keys.ts';
import { api, type ApiResult } from '../api.ts';
import {
	CHANGED,
	DraftForm,
	workingCopy,
	type DraftView,
	type Options,
} from '../content/draft-form.svelte.ts';
import { LocalCopies, type LocalCopy } from './local-copy.ts';
import { Connection, PORTION } from './shared-form/connection.svelte.ts';
import {
	History,
	MOVE,
	OFFLINE,
	type ArrangeStep,
	type UndoClash,
} from './shared-form/history.svelte.ts';
import { Outbox, sizeOf, type Batch } from './shared-form/outbox.svelte.ts';
import { arrangeIn, componentsOf } from './shared-form/page-edits.ts';
import { PresenceLink } from './shared-form/presence-link.svelte.ts';
import { SharedCopy } from './shared-form/shared-copy.ts';
import { Texts } from './shared-form/texts.svelte.ts';

const newId = () => Math.random().toString(36).slice(2);

/** A text that lost its place while this person was writing it. */
interface Displaced {
	/** Who removed the element. */
	name: string;
	/** What was removed, and the element in it that was being edited. */
	removed: string;
	element: string;
	field: string;
	value: unknown;
}

/**
 * A draft that several people edit at the same time. The server has the shared working copy, and
 * this form shows it together with what is not sent yet. Each part in `shared-form/` has its own
 * state. What touches several of them, and in which order, is here.
 */
export class SharedForm extends DraftForm<DraftAddress> {
	readonly #client = newId();
	readonly #query = new URLSearchParams({ locale: this.locale }).toString();
	readonly #address = `${this.path}/live?${this.#query}` as const;
	readonly #local: LocalCopies;
	readonly #copy = new SharedCopy(this, { ...workingCopy(this.stored) });
	readonly #connection = new Connection({
		stream: `/admin/api/${this.#address}&client=${this.#client}`,
		entry: `${this.path}?${this.#query}`,
		onstate: (state) => {
			this.#take(state);
			this.#presence.tellAgain();
			void this.#outbox.flush();
		},
		onedit: (edit) => void this.#receive(edit),
		onpeople: (people) => this.#presence.meet(people),
		ongazes: (gazes) => this.#presence.see(gazes),
		onsaved: ({ name }) => (this.#savedBy = name),
		onlost: () => this.#presence.clear(),
		onrefused: (reason) => (this.failure = reason),
		onbusy: (description) =>
			toast.error('The page did not open', { description, duration: Infinity }),
		onend: () => {
			this.ready = false;
			this.#presence.clear();
			this.#store();
		},
		isIdle: () => this.#outbox.unsynced === 0,
	});
	readonly #presence = new PresenceLink(
		this,
		this.#connection,
		this.#client,
		`${this.path}/presence?${this.#query}`,
	);
	readonly #texts = new Texts(this, {
		onedit: (handle, change, value, isOwn) => {
			this.#outbox.addText(handle, change);
			this.values[handle] = value();
			this.#edited(isOwn);
		},
		onstep: (handle) => this.#history.addText(handle),
	});
	readonly #outbox = new Outbox(this, this.#copy, this.#connection, {
		address: this.#address,
		client: this.#client,
		onstate: (state) => this.#take(state),
		onaccepted: (batch, answer) => this.#accept(batch, answer),
		onrefused: (batch, message) => {
			this.#history.forget(batch.arrangements.map(({ id }) => id));
			this.#show();
			toast.error('The change was not accepted', { description: message });
		},
		onsettled: () => this.#store(),
	});
	readonly #history = new History(this, this.#texts, {
		put: (handle, value) => this.#put(handle, value),
		rearrange: (field, operations) => this.#arrange(field, operations),
		arrange: (field, operations) => this.arrange(field, operations),
		onclash: (path, clash) => void this.#compare(path, clash),
	});

	#typing = $state(false);
	#typingTimer: number | undefined;
	#storeTimer: number | undefined;
	/** Runs at each edit of this person. */
	onown: (() => void) | undefined;
	clash = $state.raw<UndoClash>();
	/** Edits that need a decision: from a closed form, or of a field that someone changed first. */
	local = $state.raw<LocalCopy & { found: boolean }>();
	/** Time of the last edit in the shared copy. */
	changed = $state<number>();
	displaced = $state.raw<Displaced>();
	/** Grows when the shared copy on the server has something new. */
	synced = $state(0);
	/** The one who saved the draft last, if someone else. */
	#savedBy = $state('');

	constructor(view: DraftView, path: DraftAddress, user: string, options?: Options) {
		super(view, path, options);
		this.ready = false;
		this.#local = new LocalCopies(`${user}:${path}:${view.locale}`, this.#client);
		addEventListener('pagehide', this.#onpagehide);
		this.#connection.open();
	}

	get link() {
		return this.#connection.link;
	}
	/** The shared copy is at hand, so an action takes the edits of everyone. */
	readonly online = $derived(this.ready && this.link === 'open');
	/** The entry was deleted, or it is closed to this person now. */
	get gone() {
		return this.#connection.gone;
	}
	get people() {
		return this.#presence.people;
	}
	/** By the open form of a person. */
	get gazes() {
		return this.#presence.gazes;
	}
	/** Edits that are only in this browser. */
	readonly unsynced = $derived(this.#outbox.unsynced);
	readonly canUndo = $derived(this.mayEdit && this.ready && this.#history.canUndo);
	readonly canRedo = $derived(this.mayEdit && this.ready && this.#history.canRedo);
	override readonly status = $derived.by(() => {
		if (this.gone) return 'Deleted';
		if (!this.ready) return this.link === 'offline' ? 'Offline' : 'Connecting';
		if (this.link === 'offline') return this.unsynced > 0 ? 'Stored locally' : 'Offline';
		if (this.link === 'retrying') return 'Reconnecting';
		if (!this.mayEdit) return 'Read only';
		if (this.newer) return 'Saving paused';
		if (this.saving) return 'Saving draft';
		if (this.failure) return 'Save failed';
		if (this.#typing || this.unsynced > 0) return 'Editing';
		if (this.dirty) return 'Changes synced';
		if (this.#savedBy) return `${this.#savedBy} saved the draft`;
		return this.savedOnce && this.stored.draft ? 'Draft saved' : '';
	});

	#onpagehide = () => {
		this.#store();
		this.#outbox.sendLast();
	};
	/** The form is gone from the screen. */
	close = () => {
		this.#outbox.cancelTimer();
		void this.#outbox.flush().then(() => {
			this.#connection.close();
			this.#outbox.cancelTimer();
			clearTimeout(this.#typingTimer);
			clearTimeout(this.#storeTimer);
			this.#store();
			this.#local.close();
		});
		this.#connection.unlisten();
		removeEventListener('pagehide', this.#onpagehide);
		this.dismissNotice();
	};

	// ——— From the server ———

	#take(state: CopyState) {
		// A late answer does not bring back an entry that is gone.
		if (this.gone) return;
		const isNew = state.id !== this.#copy.id;
		if (!isNew && state.rev < this.#copy.rev) return;
		const isFirst = this.#copy.id === '';
		/** Edits for a copy that is gone cannot be merged by Yjs, so they are made again. */
		const lost = isNew && !isFirst && !this.#outbox.isEmpty ? this.#outbox.unsent() : undefined;
		if (isNew) {
			this.#copy.begin(state.id);
			this.#outbox.clear();
			this.#history.clear();
			this.#texts.replace(state.texts);
		}
		this.learn(state.stored);
		if (state.newer) this.learn(state.newer);
		const isClash = state.newer !== undefined && this.newer === undefined;
		void this.#texts.keepCaret(() => {
			if (!isNew) {
				for (const [handle, { state: update }] of Object.entries(state.texts)) {
					this.#texts.merge(handle, update);
				}
			}
			const values = { ...workingCopy(state.stored), ...state.values };
			this.#copy.replace(state.rev, values, state.keep);
			this.changed = state.changed;
			this.stored = state.stored;
			this.newer = state.newer;
			this.mayEdit = state.mayEdit;
			this.ready = true;
			this.synced++;
			this.#show();
		});
		if (isClash) {
			toast('File changed on disk', {
				id: CHANGED,
				description: 'All edits are safe. Saving is paused.',
				action: { label: 'Compare', onClick: () => (this.comparing = true) },
			});
		} else if (!state.newer) this.dismissNotice();
		if (lost) this.#again(lost);
		this.#outbox.count();
		if (isFirst) void this.#find();
	}
	/** Everything on the screen: the shared copy, and over it what is not sent yet. */
	#show() {
		const all = { ...this.#outbox.values(), ...this.#texts.values() };
		this.values = Object.fromEntries(
			Object.entries(all).filter(([, value]) => value !== null && value !== undefined),
		);
		this.kept = this.#outbox.kept();
	}
	async #receive({ rev, changed, texts, values, keep, names, by }: CopyEdit) {
		if (names) this.learn({ ...this.stored, ...names });
		await this.#texts.keepCaret(() => {
			for (const { handle, update } of texts) {
				if (this.#texts.has(handle)) this.#texts.merge(handle, update);
			}
			if (rev <= this.#copy.rev) return;
			const before = this.shown;
			this.#copy.follow(rev, values, keep);
			this.changed = changed;
			this.synced++;
			this.#savedBy = '';
			this.#show();
			this.#displace(before, by.name);
		});
	}
	/** What a person was writing is not lost with the element that someone has removed. */
	#displace(before: Values, name: string) {
		const { editing } = this.#presence;
		if (editing === undefined) return;
		const { field, id, prop } = partsOf(editing);
		const found = elementAt(before[field], id);
		if (!found || prop === undefined || nodeAt(this.shown[field], found.node.id)) return;
		const components = componentsOf(this, field);
		const top = found.parents.find(({ id }) => !nodeAt(this.shown[field], id)) ?? found.node;
		const info = own(components, found.node.component);
		this.displaced = {
			name,
			removed: labelOfNode(components, top),
			element: labelOfNode(components, found.node),
			field: info?.fields.find(({ handle }) => handle === prop)?.label ?? prop,
			value: $state.snapshot(found.node.props?.[prop]),
		};
		this.#outbox.drop([editing]);
		this.#presence.loseField();
	}

	// ——— Edits of this person ———

	override sharedText(handle: string) {
		return this.#texts.editing(handle);
	}
	/** `isOwn`: the person has done it themselves. */
	#edited(isOwn = true) {
		if (isOwn) this.onown?.();
		this.#savedBy = '';
		this.#typing = true;
		clearTimeout(this.#typingTimer);
		this.#typingTimer = window.setTimeout(() => (this.#typing = false), 1000);
		this.#outbox.count();
		// The browser keeps an edit before it goes to the server.
		clearTimeout(this.#storeTimer);
		this.#storeTimer = window.setTimeout(() => this.#store(), PORTION);
		this.#outbox.sendSoon();
	}
	override set(handle: string, value: unknown) {
		if (!this.mayEdit || !this.ready) return;
		if (!this.has(handle)) return this.#sayGone();
		if (this.isOriginOnly(handle)) return;
		const next = $state.snapshot(value);
		const before = $state.snapshot(readPath(this.values, handle));
		if (same(before, next)) {
			this.#write(handle, next);
			return;
		}
		if (this.#texts.has(handle)) {
			this.#texts.write(handle, next);
			return;
		}
		this.#put(handle, next);
		this.#history.addValue(handle, before, next);
	}
	#write(path: string, value: unknown) {
		const { field } = partsOf(path);
		this.values[field] = writePath({ [field]: $state.snapshot(this.values[field]) }, path, value);
	}
	#sayGone() {
		toast('This element is no longer on the page', {
			id: MOVE,
			description: 'Someone removed it, so your edit of it was not kept.',
		});
	}
	/** Changes a field that is replaced as a whole, or one value of an element. */
	#put(handle: string, value: unknown) {
		this.#outbox.addValue(handle, value);
		this.#write(handle, value);
		this.#edited();
	}
	/**
	 * Changes the structure of a page, as one step of the history. Returns why it did not.
	 * `isLocked` adds locks that only this person has.
	 */
	arrange(
		field: string,
		operations: Operation[],
		isLocked?: (node: CompositionNode) => boolean,
	): string | undefined {
		const step = this.#arrange(field, operations, isLocked);
		if (typeof step === 'string') return step;
		if (step.changes.length > 0) this.#history.addArrangement(step);
		return undefined;
	}
	#arrange(
		field: string,
		operations: Operation[],
		isLocked?: (node: CompositionNode) => boolean,
	): string | ArrangeStep {
		if (!this.mayEdit || !this.ready) return 'The page cannot be edited right now';
		// Others cannot see it before the connection is back, and by then the place can be gone.
		if (this.link !== 'open') return OFFLINE;
		const components = componentsOf(this, field);
		const shown = this.shown[field];
		for (const operation of operations) {
			if (operation.do !== 'move' && operation.do !== 'remove') continue;
			const holder = this.people.find(({ moving }) => moving === `${field}.${operation.id}`);
			const node = holder && nodeAt(shown, operation.id);
			if (node) return `${holder.name} is moving ${labelOfNode(components, node)}`;
		}
		const now = { [field]: $state.snapshot(this.values[field]) };
		const outcome = arrangeIn(this, now, field, operations, isLocked);
		if (outcome.refused !== undefined) return outcome.refused;
		const { changes } = outcome;
		const step = {
			kind: 'arrange' as const,
			handle: `${field}.${changes.at(-1)?.id ?? ''}`,
			id: newId(),
			changes,
			at: 0,
		};
		if (changes.length === 0) return step;
		this.#outbox.addArrangement({ id: step.id, field, operations }, outcome.value);
		this.values[field] = outcome.value;
		this.#outbox.dropLost(field);
		this.#edited();
		return step;
	}
	override keep(handle: string, on: boolean) {
		super.keep(handle, on);
		this.#outbox.addKeep(handle, on);
		this.#edited();
	}

	// ——— History ———

	/** Returns what to show. */
	#move(from: 'undo' | 'redo', isAll = false): string | undefined {
		if (!this.mayEdit || !this.ready) return undefined;
		return this.#history.move(from, isAll);
	}
	undo = () => void this.focusField(this.#move('undo'));
	redo = () => void this.focusField(this.#move('redo'));
	/** Undo of everything this person has done here. Redo brings it back. */
	discardMine = () => {
		while (this.#move('undo', true));
	};
	/** An edit that someone has built on is not taken back before the person has seen both. */
	async #compare(path: string, clash: Omit<UndoClash, 'name'>) {
		const done = (await this.activity()) ?? [];
		const last = done.find(
			(one) =>
				one.locale === this.locale &&
				one.path !== undefined &&
				(one.path === path || path.startsWith(`${one.path}.`)) &&
				['changed', 'styled'].includes(one.kind),
		);
		this.clash = { ...clash, name: last?.by.name };
	}
	override onkeydown = (event: KeyboardEvent) => {
		if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
		if ((event.key.toLowerCase() === 's' || event.code === 'KeyS') && !event.shiftKey) {
			event.preventDefault();
			if (!event.repeat) void this.save();
			return;
		}
		const move = historyKey(event);
		if (!move) return;
		event.preventDefault();
		event.stopPropagation();
		this[move]();
	};

	// ——— To the server ———

	/** What everyone has done since the entry was opened, the newest first. */
	activity = async () => {
		const result = await api('GET', `${this.path}/activity?${this.#query}`);
		return result.ok ? result.data.activity : undefined;
	};
	/** Tells the others where this person is and what they point at. */
	present(look: Partial<Look>, gaze?: Gaze) {
		this.#presence.present(look, gaze);
	}
	/** Tells the others which field has the cursor. */
	focus(path: string | undefined) {
		this.#presence.focus(path);
	}
	/** Tells the others which element is on its way to another place. */
	carry(path: string | undefined) {
		this.present({ moving: path });
	}
	/** What else is lost together with the element. */
	inside = (path: string) =>
		api('GET', `${this.path}/inside?${new URLSearchParams({ locale: this.locale, path })}`);
	/** For an action of the server on what is on the screen. */
	sync = () => this.#outbox.flush();
	#accept(batch: Batch, answer: EditAnswer) {
		const { rev, conflicts, gone, fields, changes, refused: closed } = answer;
		if (sizeOf(batch) > 0) this.#copy.own(rev);
		this.#outbox.drop(gone);
		if (gone.length > 0 && !this.displaced) this.#sayGone();
		for (const [field, value] of Object.entries(fields)) this.#copy.share(field, value, rev);
		this.#history.correct(changes);
		const [reason] = Object.values(closed);
		if (reason !== undefined) {
			this.#history.forget(Object.keys(closed));
			toast('The structure stayed as it was', { id: MOVE, description: reason });
		}
		const refused = Object.keys(conflicts);
		if (refused.length > 0) {
			const pick = (from: Values) =>
				Object.fromEntries(refused.map((handle) => [handle, from[handle] ?? null]));
			const mine = Object.fromEntries(
				refused.map((handle) => [
					handle,
					(this.#outbox.waiting(handle) ?? batch.values.get(handle))?.value,
				]),
			);
			this.#outbox.drop(refused);
			this.#ask({ time: Date.now(), base: pick(this.#outbox.before), mine }, false);
			for (const [handle, value] of Object.entries(conflicts)) this.#copy.share(handle, value, rev);
		}
		for (const [handle, { value }] of batch.values) {
			if (!(handle in conflicts) && !gone.includes(handle)) this.#copy.share(handle, value, rev);
		}
		this.#copy.shareKeep(batch.keep, batch.unkeep);
		this.#outbox.forgetSent();
		this.changed = Date.now();
		if (sizeOf(batch) > 0) this.synced++;
		this.#show();
		this.#outbox.count();
	}

	// ——— Edits that are only here ———

	#store() {
		const { local } = this;
		const hasUnsent = !this.#outbox.isEmpty;
		if (!hasUnsent && !local) {
			this.#local.write(undefined);
			return;
		}
		const unsent = this.#outbox.unsent();
		const stored = this.#local.write({
			time: hasUnsent ? unsent.time : local!.time,
			base: { ...local?.base, ...unsent.base },
			mine: { ...local?.mine, ...unsent.mine },
		});
		if (!stored && this.link === 'offline') {
			toast.error('The browser cannot store your changes', {
				id: MOVE,
				description: 'Keep this page open until the connection is back.',
			});
		}
	}
	#ask(copy: LocalCopy, found: boolean) {
		this.local = {
			time: copy.time,
			base: { ...copy.base, ...this.local?.base },
			mine: { ...this.local?.mine, ...copy.mine },
			found: found || this.local?.found === true,
		};
		this.#store();
	}
	async #find() {
		const left = await this.#local.takeLeft();
		if (!left || this.#connection.isClosed) return;
		const isNews = ([handle, value]: [string, unknown]) =>
			this.fields.some((one) => one.handle === partsOf(handle).field && !this.isLocked(one)) &&
			this.has(handle) &&
			!same(readPath(this.values, handle), value);
		const mine = Object.fromEntries(Object.entries(left.mine).filter(isNews));
		if (Object.keys(mine).length > 0) this.#ask({ ...left, mine }, true);
		else this.#store();
	}
	/** Edits for a copy that is no longer there. What others have changed too needs a decision. */
	#again({ time, base, mine }: LocalCopy) {
		const clash: Values = {};
		for (const [handle, value] of Object.entries(mine)) {
			const now = readPath(this.values, handle);
			if (!this.has(handle)) this.#sayGone();
			else if (same(now, base[handle])) this.set(handle, value);
			else if (!same(now, value)) clash[handle] = value;
		}
		if (Object.keys(clash).length > 0) this.#ask({ time, base, mine: clash }, false);
	}
	/** Handles in `drop` keep the shared version. */
	decide(drop: string[]) {
		const { mine = {} } = this.local ?? {};
		this.local = undefined;
		for (const [handle, value] of Object.entries(mine)) {
			if (!drop.includes(handle)) this.set(handle, value);
		}
		this.#store();
	}

	// ——— Save, compare, restore ———

	/** Sends what is left, then asks for an action over the whole copy. */
	async #act(
		action: 'save-copy' | 'resolve-copy' | 'restore-copy',
		body: object = {},
	): Promise<ApiResult<CopyState> | undefined> {
		if (!(await this.#outbox.flush())) return undefined;
		const result = await api('POST', `${this.path}/${action}?${this.#query}`, {
			client: this.#client,
			...body,
		});
		const state = result.ok
			? result.data
			: (result.details as { state?: CopyState } | undefined)?.state;
		if (state) this.#take(state);
		return result;
	}
	/** One draft with the edits of everyone. */
	override async save(): Promise<boolean> {
		if (!this.mayEdit || !this.ready || this.newer || this.saving) return false;
		this.saving = true;
		this.#outbox.cancelTimer();
		const result = await this.#act('save-copy');
		this.saving = false;
		if (!result) return false;
		if (result.ok) {
			this.errors = [];
			this.failure = undefined;
			this.savedOnce = true;
			this.#savedBy = '';
			this.#typing = false;
			return true;
		}
		// The comparison is on the screen already.
		if (result.status === 409) return false;
		this.errors = result.errors;
		this.failure = result;
		void this.focusField(result.errors[0]?.handle);
		return false;
	}
	override resolve = async (take: string[]) => {
		const result = await this.#act('resolve-copy', { rev: this.#copy.rev, take });
		if (result?.ok) await this.save();
		else this.#notDone(result);
	};
	/** Everyone's edits give way to a stored version. */
	restore = async (to: 'draft' | 'live') => {
		const result = await this.#act('restore-copy', { rev: this.#copy.rev, to });
		if (!result?.ok) this.#notDone(result);
		return result?.ok === true;
	};
	#notDone(result: ApiResult<unknown> | undefined) {
		if (result?.ok) return;
		toast.error('Nothing was changed', {
			description:
				result?.status === 409
					? 'Someone edited the entry at the same time. Look at it again.'
					: (result?.message ?? 'Your latest edits have not reached the server yet.'),
		});
	}
	/** After publishing. The shared copy itself arrives by the open connection. */
	override refresh = (current: EntryVersions) => {
		this.learn(current);
		this.stored = current;
		this.#show();
	};
}
