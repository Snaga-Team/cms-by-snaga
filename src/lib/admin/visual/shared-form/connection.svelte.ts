import type {
	CopyEdit,
	CopyGaze,
	CopyPerson,
	CopySaved,
	CopyState,
} from '../../../server/visual/copy-types.ts';
import { api, type ApiResult } from '../../api.ts';

type Failure = Extract<ApiResult<unknown>, { ok: false }>;
/** `retrying`: the connection has just been lost. */
type Link = 'open' | 'retrying' | 'offline' | 'closed';

/** What this person does goes to the others in portions. */
export const PORTION = 150;
/** A tab in the background gives its connection back: a browser has only six of them. */
const HIDDEN = 30_000;

interface Options {
	/** Of the stream, with the id of this form. */
	stream: string;
	/** Of the entry: it says why the stream was refused. */
	entry: string;
	onstate: (state: CopyState) => void;
	onedit: (edit: CopyEdit) => void;
	onpeople: (people: CopyPerson[]) => void;
	ongazes: (gazes: CopyGaze[]) => void;
	onsaved: (saved: CopySaved) => void;
	/** The stream is lost, and it is tried again after this. */
	onlost: () => void;
	/** The session is over. */
	onrefused: (reason: Failure) => void;
	/** The entry was deleted, or it is closed to this person now. */
	onend: () => void;
	/** The server lets no more people in now. It is not asked again. */
	onbusy: (message: string) => void;
	/** Nothing is on the way, so a hidden tab may close the stream. */
	isIdle: () => boolean;
}

/** The stream from the server: opens it, opens it again, and gives its events in their order. */
export class Connection {
	readonly #options: Options;
	#source: EventSource | undefined;
	#attempts = 0;
	#retry: number | undefined;
	#hide: number | undefined;
	#closed = false;
	/** A demo gives the entry once and keeps no stream. */
	#once = false;
	/** The stream is not opened any more. */
	#done = false;
	/** Events that wait for the end of a letter. */
	#held: (() => void)[] | undefined;
	#link = $state<Link>('retrying');
	#gone = $state(false);

	constructor(options: Options) {
		this.#options = options;
	}
	get link() {
		return this.#link;
	}
	get gone() {
		return this.#gone;
	}
	/** Nobody else is ever here, and nobody wants to know about this form. */
	get isAlone() {
		return this.#once;
	}
	/** The form is no longer on the screen, and its last edits have been sent. */
	get isClosed() {
		return this.#closed;
	}

	open() {
		document.addEventListener('visibilitychange', this.#onvisibility);
		addEventListener('online', this.#ononline);
		addEventListener('compositionstart', this.#oncompose, true);
		addEventListener('compositionend', this.#oncompose, true);
		this.#connect();
	}
	/** The browser has nothing more to say. The stream stays until `close`. */
	unlisten() {
		document.removeEventListener('visibilitychange', this.#onvisibility);
		removeEventListener('online', this.#ononline);
		removeEventListener('compositionstart', this.#oncompose, true);
		removeEventListener('compositionend', this.#oncompose, true);
	}
	close() {
		this.#closed = true;
		this.#disconnect();
		clearTimeout(this.#hide);
	}

	#connect() {
		if (this.#closed || this.#gone || this.#done || this.#source) return;
		const source = new EventSource(this.#options.stream);
		this.#source = source;
		const on = <T>(name: string, run: (data: T) => void) =>
			source.addEventListener(name, (event) => {
				const data = JSON.parse((event as MessageEvent<string>).data) as T;
				const tell = () => {
					// It was held, and the entry has gone meanwhile.
					if (!this.#gone) run(data);
				};
				if (this.#held) this.#held.push(tell);
				else tell();
			});
		on('once', () => (this.#once = true));
		on<{ message: string }>('refused', ({ message }) => {
			this.#done = true;
			this.#disconnect();
			this.#link = 'offline';
			this.#options.onbusy(message);
		});
		on<CopyState>('state', (state) => {
			if (this.#once) {
				this.#done = true;
				this.#disconnect();
			}
			this.#attempts = 0;
			this.#link = 'open';
			this.#options.onstate(state);
		});
		on<CopyEdit>('edit', this.#options.onedit);
		on<CopyPerson[]>('people', this.#options.onpeople);
		on<CopyGaze[]>('gazes', this.#options.ongazes);
		on<CopySaved>('saved', this.#options.onsaved);
		on('gone', () => this.end());
		source.addEventListener('error', () => {
			if (this.#source === source) void this.lost();
		});
	}
	#disconnect() {
		this.#source?.close();
		this.#source = undefined;
		clearTimeout(this.#retry);
	}
	/** The stream has failed, or a request says that the server does not answer. */
	async lost() {
		this.#disconnect();
		if (this.#closed || this.#gone || this.#done) return;
		this.#attempts++;
		this.#options.onlost();
		if (this.#attempts === 1) this.#link = 'retrying';
		else {
			// The stream does not say why it was refused.
			const reason = await api('GET', this.#options.entry);
			if (this.#closed || this.#gone || this.#source) return;
			if (reason.status === 404) return this.end();
			if (reason.status === 401) this.#options.onrefused(reason as Failure);
			this.#link = 'offline';
		}
		const wait = Math.min(300 * 2 ** (this.#attempts - 1), 10_000);
		clearTimeout(this.#retry);
		this.#retry = window.setTimeout(() => this.#connect(), wait);
	}
	/** The entry was deleted, or it is closed to this person now. */
	end() {
		this.#disconnect();
		this.#gone = true;
		this.#link = 'closed';
		this.#options.onend();
	}

	#ononline = () => {
		if (this.#source || this.#gone || this.#done) return;
		this.#link = 'retrying';
		clearTimeout(this.#retry);
		this.#connect();
	};
	#onvisibility = () => {
		clearTimeout(this.#hide);
		if (document.visibilityState === 'visible') {
			if (this.#link === 'open') this.#connect();
			return;
		}
		this.#hide = window.setTimeout(() => {
			if (this.#link === 'open' && this.#options.isIdle()) this.#disconnect();
		}, HIDDEN);
	};
	/** A change from outside breaks a letter that is typed in several steps. */
	#oncompose = ({ type }: Event) => {
		if (type === 'compositionstart') {
			this.#held ??= [];
			return;
		}
		// The browser reports the text itself after this event.
		setTimeout(() => {
			const held = this.#held ?? [];
			this.#held = undefined;
			for (const run of held) run();
		});
	};
}
