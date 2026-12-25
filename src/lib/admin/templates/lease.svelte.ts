import type { LeaseAddress } from '../../api-routes.ts';
import type { LeaseAction } from '../../server/templates/leases.ts';
import type { LeaseView } from '../../server/templates/templates-types.ts';
import { api } from '../api.ts';

/** Three signs fit in the time after which the server takes the editor for gone. */
const BEAT = 10_000;
/** Another variant of the same thing opens in place of this one, and its editor stays the same. */
const PAUSE = 1000;
const leaving = new Map<string, ReturnType<typeof setTimeout>>();

/** Who edits a template, a shared section or a shared style now. One person at a time. */
export class EditorLease {
	readonly #path: LeaseAddress;
	readonly #onchange: (next: LeaseView, before: LeaseView) => Promise<void> | void;
	view = $state.raw<LeaseView>()!;
	busy = $state(false);
	#latest = 0;
	readonly #timer: ReturnType<typeof setInterval>;

	/** `onchange` ends before the answer counts: the form has to be up to date by then. */
	constructor(
		path: LeaseAddress,
		view: LeaseView,
		onchange: (next: LeaseView, before: LeaseView) => Promise<void> | void,
	) {
		this.#path = path;
		this.view = view;
		this.#onchange = onchange;
		this.#timer = setInterval(() => void this.act('hold'), BEAT);
		clearTimeout(leaving.get(path));
		leaving.delete(path);
	}
	/** Without a connection everything stays: the server checks every change anyway. */
	async act(action: LeaseAction, to?: string): Promise<boolean> {
		const request = ++this.#latest;
		if (action !== 'hold') this.busy = true;
		const result = await api('POST', this.#path, { action, ...(to && { to }) });
		if (request === this.#latest) {
			if (result.ok) await this.#onchange(result.data, this.view);
			// Something newer was asked for meanwhile.
			if (result.ok && request === this.#latest) this.view = result.data;
			this.busy = false;
		}
		return result.ok;
	}
	/** Survives the closing of the page. */
	#release = () =>
		navigator.sendBeacon(
			`/admin/api/${this.#path}`,
			new Blob([JSON.stringify({ action: 'release' })], { type: 'application/json' }),
		);
	onpagehide = () => void this.#release();
	close() {
		clearInterval(this.#timer);
		this.#latest++;
		leaving.set(
			this.#path,
			setTimeout(() => {
				leaving.delete(this.#path);
				this.#release();
			}, PAUSE),
		);
	}
}
