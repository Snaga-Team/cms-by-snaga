import { partsOf } from '../../../composition.ts';
import { same } from '../../../merge.ts';
import type { Gaze } from '../../../preview/messages.ts';
import type { CopyGaze, CopyPerson, CopyPresence } from '../../../server/visual/copy-types.ts';
import type { Look } from '../../../server/visual/working-copies-types.ts';
import { api } from '../../api.ts';
import type { DraftForm } from '../../content/draft-form.svelte.ts';
import { PORTION, type Connection } from './connection.svelte.ts';

/** Where another form points, and since when. */
interface SeenGaze extends Gaze {
	movedAt: number;
}

/** Who else is here, and what they know about this form. */
export class PresenceLink {
	readonly #form: DraftForm;
	readonly #connection: Connection;
	readonly #client: string;
	readonly #address: string;
	#people = $state.raw<CopyPerson[]>([]);
	#gazes = $state.raw<ReadonlyMap<string, SeenGaze>>(new Map());
	#editing: string | undefined;
	#look: Look = { view: 'form' };
	#gaze: Gaze = {};
	/** What the others know about this form. */
	#told = '';
	#telling = false;

	constructor(form: DraftForm, connection: Connection, client: string, address: string) {
		this.#form = form;
		this.#connection = connection;
		this.#client = client;
		this.#address = address;
	}
	get people() {
		return this.#people;
	}
	/** By the open form of a person. */
	get gazes() {
		return this.#gazes;
	}
	/** The field, or the value of an element, that has the cursor. */
	get editing() {
		return this.#editing;
	}

	meet(people: CopyPerson[]) {
		// Nobody has needed to know where this one points before.
		const isFirst = this.#people.length === 0;
		this.#people = people;
		if (isFirst) void this.#tell();
	}
	see(gazes: CopyGaze[]) {
		this.#gazes = new Map(
			gazes.map(({ client, ...gaze }) => {
				const last = this.#gazes.get(client);
				const isStill = last !== undefined && same(last.pointer, gaze.pointer);
				return [client, { ...gaze, movedAt: isStill ? last.movedAt : Date.now() }];
			}),
		);
	}
	/** Without the connection nobody is known to be here. */
	clear() {
		this.#people = [];
		this.#gazes = new Map();
	}
	/** After a new connection the others know nothing. */
	tellAgain() {
		this.#told = '';
		void this.#tell();
	}
	/** Tells the others where this person is and what they point at. */
	present(look: Partial<Look>, gaze: Gaze = this.#gaze) {
		this.#look = { ...this.#look, ...look };
		this.#gaze = gaze;
		void this.#tell();
	}
	/** Tells the others which field has the cursor. */
	focus(path: string | undefined) {
		const field = path === undefined ? undefined : this.#form.fieldAt(path);
		const { id, prop } = partsOf(path ?? '');
		if (field?.type !== 'visual_editor') this.#editing = field?.handle;
		else this.#editing = prop === undefined ? undefined : `${field.handle}.${id}.${prop}`;
		void this.#tell();
	}
	/** The element with the cursor is gone. The others hear of it with the next thing. */
	loseField() {
		this.#editing = undefined;
	}
	/** One request at a time, and always the latest place. A lost one is not sent again. */
	async #tell() {
		if (this.#telling || this.#connection.isAlone) return;
		this.#telling = true;
		const connection = this.#connection;
		while (connection.link === 'open' && !connection.isClosed && !connection.gone) {
			const presence: CopyPresence = {
				look: { ...this.#look, editing: this.#editing },
				gaze: this.#people.length > 0 ? this.#gaze : {},
			};
			const text = JSON.stringify(presence);
			if (text === this.#told) break;
			this.#told = text;
			await api('POST', this.#address, { client: this.#client, ...presence });
			await new Promise((resolve) => setTimeout(resolve, PORTION));
		}
		this.#telling = false;
	}
}
