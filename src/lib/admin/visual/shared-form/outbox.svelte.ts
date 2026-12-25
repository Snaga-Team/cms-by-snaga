import type { DraftAddress } from '../../../api-routes.ts';
import * as Y from 'yjs';
import type { Arrangement } from '../../../arrangement.ts';
import { partsOf, readPath, writePath } from '../../../composition.ts';
import { isEmpty } from '../../../is-empty.ts';
import type { Values } from '../../../merge.ts';
import type { CopyState, EditAnswer } from '../../../server/visual/copy-types.ts';
import { encodeUpdate } from '../../../shared-text.ts';
import { api } from '../../api.ts';
import type { DraftForm } from '../../content/draft-form.svelte.ts';
import type { LocalCopy } from '../local-copy.ts';
import { PORTION, type Connection } from './connection.svelte.ts';
import { arrangeIn, withEdit } from './page-edits.ts';
import type { SharedCopy } from './shared-copy.ts';

/** Edits on the way to the server. */
export interface Batch {
	/** The server does them before the values. */
	arrangements: Arrangement[];
	texts: Map<string, Uint8Array[]>;
	values: Map<string, { value: unknown; was: unknown }>;
	origins: Values;
	keep: Values;
	unkeep: Set<string>;
}
const newBatch = (): Batch => ({
	arrangements: [],
	texts: new Map(),
	values: new Map(),
	origins: {},
	keep: {},
	unkeep: new Set(),
});
export const sizeOf = ({ arrangements, texts, values, keep, unkeep }: Batch) =>
	arrangements.length + texts.size + values.size + Object.keys(keep).length + unkeep.size;

/** The server has answered, so there is no hurry to ask again. */
const REFUSED = 10_000;

interface Options {
	/** Where edits go. */
	address: `${DraftAddress}/live?${string}`;
	client: string;
	/** The server has another state of the copy than this form thinks. */
	onstate: (state: CopyState) => void;
	onaccepted: (batch: Batch, answer: EditAnswer) => void;
	/** The server does not take the values and arrangements. Texts are in the queue again. */
	onrefused: (batch: Batch, message: string) => void;
	/** No request is on the way any more. */
	onsettled: () => void;
}

/**
 * Edits of this person that the server has not confirmed. One request at a time: what is done
 * meanwhile waits in the next batch, and a lost request goes again as it was.
 */
export class Outbox {
	readonly #form: DraftForm;
	readonly #copy: SharedCopy;
	readonly #connection: Connection;
	readonly #options: Options;
	#next = newBatch();
	#sending: Batch | undefined;
	#running: Promise<boolean> | undefined;
	#timer: number | undefined;
	/** Why texts alone were not taken. They go again until they are. */
	#refusal: DraftForm['failure'];
	/** Fields that are not sent yet, as they were before. */
	#before: Values = {};
	#unsynced = $state(0);

	constructor(form: DraftForm, copy: SharedCopy, connection: Connection, options: Options) {
		this.#form = form;
		this.#copy = copy;
		this.#connection = connection;
		this.#options = options;
	}
	/** How many fields the server does not have as they are here. */
	get unsynced() {
		return this.#unsynced;
	}
	get isEmpty() {
		return Object.keys(this.#before).length === 0;
	}
	get before(): Readonly<Values> {
		return this.#before;
	}
	unsent(): LocalCopy {
		const mine = Object.keys(this.#before).map((handle) => [
			handle,
			$state.snapshot(readPath(this.#form.values, handle)) ?? null,
		]);
		return { time: Date.now(), base: { ...this.#before }, mine: Object.fromEntries(mine) };
	}
	clear() {
		this.#next = newBatch();
		this.#sending = undefined;
		this.#before = {};
	}
	count() {
		const handles = [this.#sending, this.#next].flatMap((batch) =>
			batch
				? [
						...batch.arrangements.map(({ field }) => field),
						...batch.texts.keys(),
						...batch.values.keys(),
						...Object.keys(batch.keep),
						...batch.unkeep,
					]
				: [],
		);
		this.#unsynced = new Set(handles).size;
	}

	// ——— What waits. The form still has the old value when an edit is added ———

	#touch(handle: string) {
		const form = this.#form;
		if (!(handle in this.#before)) {
			this.#before[handle] = $state.snapshot(readPath(form.values, handle)) ?? null;
		}
		if (form.origin && form.isTranslation) {
			this.#next.origins[handle] = $state.snapshot(form.originAt(handle)) ?? null;
		}
	}
	addText(handle: string, change: Uint8Array) {
		this.#touch(handle);
		const { texts } = this.#next;
		texts.set(handle, [...(texts.get(handle) ?? []), change]);
	}
	/** A field that is replaced as a whole, or one value of an element. */
	addValue(handle: string, value: unknown) {
		this.#touch(handle);
		const { values } = this.#next;
		const { field, id } = partsOf(handle);
		const whole = id === undefined ? undefined : values.get(field);
		if (whole) {
			// The whole field waits to be sent, so the edit goes with it.
			const next = writePath({ [field]: whole.value }, handle, value);
			values.set(field, { ...whole, value: next });
			return;
		}
		const known = this.#arranged(this.#over(this.#copy.values, this.#sending), this.#next);
		const was = values.get(handle)?.was ?? readPath(known, handle) ?? null;
		if (id === undefined) {
			for (const path of [...values.keys()]) {
				if (path.startsWith(`${handle}.`)) values.delete(path);
			}
		}
		values.set(handle, { value: isEmpty(value) ? null : value, was });
	}
	/** `value`: the whole field after it. */
	addArrangement(arrangement: Arrangement, value: unknown) {
		const { field } = arrangement;
		this.#touch(field);
		const { values } = this.#next;
		const whole = values.get(field);
		// The whole field waits to be sent, so the change goes with it.
		if (whole) values.set(field, { ...whole, value: value ?? null });
		else this.#next.arrangements.push(arrangement);
	}
	/** After an arrangement: values of elements that it has removed. */
	dropLost(field: string) {
		const { values } = this.#next;
		for (const path of [...values.keys()]) {
			if (path !== field && !this.#form.has(path)) values.delete(path);
		}
	}
	addKeep(handle: string, on: boolean) {
		if (on) {
			this.#next.keep[handle] = $state.snapshot(this.#form.originAt(handle)) ?? null;
			this.#next.unkeep.delete(handle);
		} else {
			delete this.#next.keep[handle];
			this.#next.unkeep.add(handle);
		}
	}
	/** The latest value that waits, if there is one. */
	waiting = (handle: string) => this.#next.values.get(handle);
	drop(handles: readonly string[]) {
		for (const handle of handles) this.#next.values.delete(handle);
	}
	/** After an answer: only what still waits has a value from before. */
	forgetSent() {
		const isWaiting = (handle: string) =>
			this.#next.texts.has(handle) ||
			this.#next.values.has(handle) ||
			this.#next.arrangements.some(({ field }) => field === handle);
		this.#before = Object.fromEntries(
			Object.entries(this.#before).filter(([handle]) => isWaiting(handle)),
		);
	}

	// ——— Over the shared copy ———

	/** The values of the shared copy, and over them what is not confirmed yet. */
	values = (): Values => this.#over(this.#over(this.#copy.values, this.#sending), this.#next);
	kept(): Values {
		const kept: Values = { ...this.#copy.keep };
		for (const batch of [this.#sending, this.#next]) {
			Object.assign(kept, batch?.keep);
			for (const handle of batch?.unkeep ?? []) delete kept[handle];
		}
		return kept;
	}
	/** An arrangement that no longer fits is left out: the server is about to refuse it too. */
	#arranged(values: Values, batch: Batch | undefined): Values {
		return (batch?.arrangements ?? []).reduce((all, { field, operations }) => {
			const outcome = arrangeIn(this.#form, all, field, operations);
			return outcome.refused === undefined ? { ...all, [field]: outcome.value } : all;
		}, values);
	}
	#over(values: Values, batch: Batch | undefined): Values {
		return [...(batch?.values ?? [])].reduce(
			(all, [path, { value }]) => withEdit(this.#form, all, path, value),
			this.#arranged(values, batch),
		);
	}

	// ——— To the server ———

	#later(wait: number) {
		clearTimeout(this.#timer);
		this.#timer = window.setTimeout(() => void this.flush(), wait);
	}
	/** The first letter goes at once, the next ones together. */
	sendSoon() {
		if (!this.#running) this.#later(PORTION);
	}
	cancelTimer() {
		clearTimeout(this.#timer);
	}
	#bodyOf(batch: Batch) {
		return {
			id: this.#copy.id,
			client: this.#options.client,
			arrangements: batch.arrangements,
			texts: [...batch.texts].map(([handle, updates]) => ({
				handle,
				update: encodeUpdate(Y.mergeUpdates(updates)),
			})),
			values: [...batch.values].map(([handle, edit]) => ({ handle, ...edit })),
			origins: batch.origins,
			keep: batch.keep,
			unkeep: [...batch.unkeep],
		};
	}
	/** The page is being closed, so nobody waits for the answer. */
	sendLast() {
		if (this.#unsynced === 0 || !this.#copy.id || this.#sending || sizeOf(this.#next) === 0) return;
		// If it does not arrive, the copy in the browser is found next time.
		void fetch(`/admin/api/${this.#options.address}`, {
			method: 'POST',
			keepalive: true,
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(this.#bodyOf(this.#next)),
		}).catch(() => undefined);
	}
	/** True when the server has everything. */
	flush = (): Promise<boolean> => {
		this.#running ??= this.#send().finally(() => {
			this.#running = undefined;
			this.count();
			this.#options.onsettled();
		});
		return this.#running;
	};
	async #send(): Promise<boolean> {
		const [form, connection] = [this.#form, this.#connection];
		while (this.#copy.id && form.mayEdit && !connection.gone) {
			if (!this.#sending) {
				if (sizeOf(this.#next) === 0) return true;
				this.#sending = this.#next;
				this.#next = newBatch();
			}
			const batch = this.#sending;
			// After a lost answer the same request goes again, and the server knows it.
			const result = await api('POST', this.#options.address, this.#bodyOf(batch));
			// A new copy has taken its place meanwhile.
			if (this.#sending !== batch) continue;
			if (result.ok) {
				this.#sending = undefined;
				this.#options.onaccepted(batch, result.data);
				const { failure } = form;
				if (failure && (failure.status === 401 || failure === this.#refusal)) {
					form.failure = undefined;
				}
				continue;
			}
			const { state } = (result.details ?? {}) as { state?: CopyState };
			if (result.status === 409 && state) {
				this.#options.onstate(state);
				continue;
			}
			if (result.status === 404) {
				connection.end();
				return false;
			}
			if (result.status === 0 || result.status === 401 || result.status >= 500) {
				if (result.status === 401) form.failure = result;
				else if (connection.link === 'open') void connection.lost();
				this.#later(3000);
				return false;
			}
			// The server does not take these values. Texts are not to blame.
			this.#sending = undefined;
			for (const [handle, updates] of batch.texts) {
				this.#next.texts.set(handle, [...updates, ...(this.#next.texts.get(handle) ?? [])]);
			}
			if (sizeOf({ ...batch, texts: new Map() }) === 0) {
				form.failure = this.#refusal = result;
				this.#later(REFUSED);
				return false;
			}
			this.#options.onrefused(batch, result.message);
		}
		return this.#unsynced === 0;
	}
}
