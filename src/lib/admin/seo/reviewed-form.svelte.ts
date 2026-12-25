import { toast } from 'svelte-sonner';
import type { Values } from '../../merge.ts';
import type { SeoReview } from '../../server/seo/seo-changes.ts';
import { apiAs } from '../api.ts';
import { editedTexts, flatTexts } from '../localized.ts';

export interface ReviewedView {
	/** Sent back with a change. */
	version: string | undefined;
	sites: { locale: string; prefix: string }[];
	texts: Record<string, Record<string, string>>;
	outdated: Partial<Record<string, Record<string, string>>>;
}

/**
 * Settings of SEO in the hands of a person: texts by locale and what a subclass adds. They are saved
 * after the person has seen what changes on the site.
 */
export abstract class ReviewedForm<View extends ReviewedView = ReviewedView> {
	view = $state.raw<View>()!;
	readonly origin: string;
	protected base = $state.raw<Values>({});
	/** Keys are `title.en`. */
	values = $state.raw<Values>({});
	/** Keys of outdated translations that are still right. */
	kept = $state.raw<string[]>([]);
	/** By key of a text, or as the subclass calls its parts. */
	errors = $state.raw<Record<string, string>>({});
	message = $state('');
	saving = $state(false);
	/** Open while the person looks at what changes on the site. */
	review = $state.raw<SeoReview>();
	/** The one that took the place of the one on the screen. */
	newer = $state.raw<SeoReview>();

	/** Path of the API. */
	protected readonly path: string;
	constructor(path: string, origin: string) {
		this.path = path;
		this.origin = origin;
	}

	abstract readonly changes: object;
	/** Names of what has changed, for the review. */
	abstract readonly changed: string[];
	/** Someone else has saved. The edits of the person stay. */
	protected abstract adopt(view: View): void;
	/** What the site uses while the locale has no text of its own. */
	abstract behind(name: string, locale: string): string;
	/** Key of an error that is not about a text. */
	protected abstract keyOf(area: string, at: string | undefined): string;

	/** A subclass sets its own parts too. */
	protected start(view: View) {
		this.view = view;
		this.values = this.base = flatTexts(view.texts);
		this.kept = [];
		this.errors = {};
	}
	protected readonly texts = $derived.by(() => editedTexts(this.base, this.values));
	readonly dirty = $derived.by(() => Object.keys(this.changes).length > 0 || this.kept.length > 0);

	own = (name: string, locale: string) => String(this.values[`${name}.${locale}`] ?? '');
	set(name: string, locale: string, text: string) {
		const key = `${name}.${locale}`;
		this.values = { ...this.values, [key]: text };
		this.forget(key);
	}
	protected forget(key: string) {
		if (!(key in this.errors)) return;
		const { [key]: _, ...rest } = this.errors;
		this.errors = rest;
	}
	/** One choice can be right or wrong because of another one. */
	protected forgetArea(area: string) {
		this.errors = Object.fromEntries(
			Object.entries(this.errors).filter(([key]) => !key.startsWith(`${area}.`)),
		);
	}
	isOutdated = (name: string, locale: string) =>
		this.view.outdated[name]?.[locale] !== undefined && this.own(name, locale) !== '';
	keep(name: string, locale: string, on: boolean) {
		const key = `${name}.${locale}`;
		this.kept = on ? [...this.kept, key] : this.kept.filter((one) => one !== key);
	}
	discard = () => {
		this.start(this.view);
		this.message = '';
	};

	/** The errors of the server, by what they are about in the form. */
	refuse(errors: readonly { handle: string; message: string }[]) {
		this.errors = Object.fromEntries(
			errors.map(({ handle, message }) => {
				const [area, at] = handle.replace(/^changes\.(texts\.)?/, '').split('.');
				return [this.keyOf(area!, at), message];
			}),
		);
	}
	/** The person has lost the right to edit for now. */
	protected onlocked() {}
	/** `seen` is of the review that the person has looked at. */
	save = async (seen?: string): Promise<boolean> => {
		if (this.saving || !this.dirty) return !this.saving;
		const confirmed: Record<string, string[]> = {};
		for (const key of this.kept) {
			const [name, locale] = key.split('.') as [string, string];
			(confirmed[name] ??= []).push(locale);
		}
		this.saving = true;
		this.message = '';
		const { changes, view } = this;
		const body = { changes, confirmed, version: view.version, seen };
		const result = await apiAs<View>('PUT', this.path, body);
		this.saving = false;
		if (result.ok) {
			this.start(result.data);
			this.review = this.newer = undefined;
			toast.success('SEO settings saved');
			return true;
		}
		const { error, review, current } = (result.details ?? {}) as {
			error?: string;
			review?: SeoReview;
			current?: View;
		};
		if (error === 'review-needed') this.review = review;
		else if (error === 'review-changed') this.newer = review;
		else {
			this.review = this.newer = undefined;
			if (error === 'not-editor') this.onlocked();
			if (current) this.adopt(current);
			this.message = current
				? 'Someone else saved the settings meanwhile. Their changes are here now. Check yours and save again.'
				: result.message;
			if (result.errors.length > 0) {
				this.message = '';
				this.refuse(result.errors);
			}
		}
		return false;
	};
}
