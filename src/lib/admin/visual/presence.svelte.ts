import { getContext, setContext, untrack } from 'svelte';
import { toast } from 'svelte-sonner';
import type { CopyPerson } from '../../server/visual/copy-types.ts';
import { preferences, savePreferences } from '../utilities/preferences.svelte.ts';
import type { ViewMode } from '../utilities/preferences.ts';
import { firstNameOf, readPresence, spotOf, type PresenceSettings } from './presence.ts';
import type { SharedForm } from './shared-form.svelte.ts';

const KEY = 'snaga-presence';
const CONTEXT = Symbol('presence');
const NOTICE = 'follow';
/** Another language is another form, so the person is away for a moment. */
const PATIENCE = 5000;

/** What this person looks at. */
export interface Place {
	locale: string;
	view: ViewMode;
	selected: string | undefined;
	/** Of the site, when it is not the person's own. */
	width: number | undefined;
	centre: number | undefined;
}
/** Whom this person follows, and where they were before it. */
interface Following {
	id: string;
	client: string;
	name: string;
	from: Place;
}
/** For the form of another language, which takes the place of this one. */
let handed: { path: string; place: Place; following?: Following } | undefined;

interface Options {
	form: SharedForm;
	path: string;
	here: () => Place;
	/** Shows the place in this form, without a word about the focus. */
	show: (place: Place) => void;
	/** Opens the entry in another language. */
	open: (locale: string) => void;
}

/** The other people in the entry: what is shown of them, and the one whom this person follows. */
export class Presence {
	readonly #form: SharedForm;
	readonly #options: Options;
	#settings = $state.raw(readPresence(localStorage.getItem(KEY)));
	#following = $state.raw<Following>();
	/** The form that this one takes over from has left it here. */
	readonly start: Place | undefined;

	constructor(options: Options) {
		this.#options = options;
		this.#form = options.form;
		if (handed?.path === options.path) {
			this.start = handed.place;
			this.#following = handed.following;
		}
		handed = undefined;
		options.form.onown = () => this.stop();

		// Only what has changed there: everyone else's steps come with the same list.
		$effect(() => {
			const goal = this.#goal;
			if (goal !== undefined) untrack(() => this.#go(JSON.parse(goal) as Goal));
		});
		$effect(() => {
			if (!this.#following || this.followed || this.#form.link !== 'open') return;
			const timer = setTimeout(() => this.stop(true), PATIENCE);
			return () => clearTimeout(timer);
		});
		setContext(CONTEXT, this);
	}

	readonly settings = $derived<PresenceSettings>({
		...this.#settings,
		cursors: preferences().cursors,
	});
	set({ cursors, ...changes }: Partial<PresenceSettings>) {
		if (cursors !== undefined) {
			void savePreferences({ cursors }).then((problem) => {
				if (problem) toast.error('The change was not saved', { description: problem });
			});
		}
		this.#settings = { ...this.#settings, ...changes };
		localStorage.setItem(KEY, JSON.stringify(this.#settings));
	}

	get people() {
		return this.#form.people;
	}
	get gazes() {
		return this.#form.gazes;
	}
	/** Whose choice is shown next to the same things here. A follower has none of their own. */
	readonly chosen = $derived.by(() =>
		this.#settings.selections
			? this.#form.people.flatMap((person) => {
					const spot = spotOf(person);
					const isOwn = person.locale === this.#form.locale && person.following === undefined;
					return isOwn && spot !== undefined ? [{ person, spot }] : [];
				})
			: [],
	);
	/** At this very thing, or at anything inside it. */
	at = (path: string, isDeep = false): CopyPerson[] =>
		this.chosen
			.filter(({ spot }) => spot === path || (isDeep && spot.startsWith(`${path}.`)))
			.map(({ person }) => person);

	// ——— Follow ———

	readonly following = $derived(this.#following);
	/** Their open form: the same one, or another one after they have changed the language. */
	readonly followed = $derived.by((): CopyPerson | undefined => {
		const { id, client } = this.#following ?? {};
		const theirs = this.#form.people.filter((person) => person.id === id);
		return theirs.find((person) => person.client === client) ?? theirs.at(-1);
	});
	readonly centre = $derived.by(() =>
		this.followed && this.followed.locale === this.#form.locale
			? this.#form.gazes.get(this.followed.client)?.centre
			: undefined,
	);
	readonly #goal = $derived.by(() => {
		const person = this.followed;
		if (!person) return undefined;
		const { locale, view, width } = person;
		return JSON.stringify({ locale, view, selected: spotOf(person), width } satisfies Goal);
	});

	#go({ locale, view, selected, width }: Goal) {
		const { form, path, show, open } = this.#options;
		// In the other views the site is as wide as its place on the screen.
		const place = {
			locale,
			view,
			selected,
			width: view === 'visual' ? width : undefined,
			centre: this.centre,
		};
		if (locale === form.locale) return show(place);
		handed = { path, place, following: this.#following! };
		open(locale);
	}
	follow(person: CopyPerson) {
		toast.dismiss(NOTICE);
		const { id, client, name } = person;
		// From one person to another: the place to return to is still the first one.
		const from = this.#following?.from ?? this.#options.here();
		this.#following = { id, client, name, from };
	}
	/** Nothing moves: the person goes on from what is on the screen. */
	stop = (hasLeft = false) => {
		if (!this.#following) return;
		const { name, from } = this.#following;
		this.#following = undefined;
		const now = this.#options.here();
		const isElsewhere = (['locale', 'view', 'selected', 'width'] as const).some(
			(key) => from[key] !== now[key],
		);
		toast(
			hasLeft
				? `${firstNameOf(name)} has left the entry`
				: `You no longer follow ${firstNameOf(name)}`,
			{
				id: NOTICE,
				duration: 10_000,
				...(isElsewhere && {
					action: { label: 'Go back', onClick: () => this.#return(from) },
				}),
			},
		);
	};
	#return(place: Place) {
		const { form, path, show, open } = this.#options;
		if (place.locale === form.locale) return show(place);
		handed = { path, place };
		open(place.locale);
	}
}
type Goal = Pick<Place, 'locale' | 'view' | 'selected'> & { width?: number | undefined };

/** Undefined where one person works alone, such as in a template. */
export const presenceHere = () => getContext<Presence | undefined>(CONTEXT);
