import type { AssetUse } from '../../asset-types.ts';
import { followedFrom, socialImages, type SocialImage } from '../../field-types.ts';
import { same } from '../../merge.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import { ReviewedForm, type ReviewedView } from './reviewed-form.svelte.ts';
import { siteName } from '../access/roles.ts';

interface SocialView extends ReviewedView, Record<SocialImage, AssetUse[]> {
	files: AssetRow[];
	seesLibrary: boolean;
}

/** Settings with texts and pictures for social networks: of the site or of a collection. */
export abstract class SocialForm<View extends SocialView = SocialView> extends ReviewedForm<View> {
	pictures = $state.raw<Record<SocialImage, AssetUse[]>>({ social_image: [], x_image: [] });
	/** By id. Also those that were chosen here. */
	files = $state.raw<Record<string, AssetRow>>({});
	/** The person wants to say something else on X, but has not written it yet. */
	private opensX = $state(false);

	/** What the level above has, for an empty text and an empty picture. */
	protected abstract above(name: string, locale: string): string;
	abstract pictureAbove(name: SocialImage): AssetUse | undefined;
	/** Said about a text that comes from the level above. */
	protected abstract readonly aboveName: string;
	abstract mayEditSocial(locale: string): boolean;
	abstract readonly mayShareSocial: boolean;

	protected override start(view: View) {
		super.start(view);
		const { social_image, x_image } = view;
		this.pictures = { social_image, x_image };
		this.files = Object.fromEntries(view.files.map((file) => [file.id, file]));
		this.opensX = false;
	}
	/** After `start`: what the person has changed stays. */
	protected keepPictures(
		{ pictures, files, opensX }: Pick<SocialForm, 'pictures' | 'files'> & { opensX: boolean },
		changes: object,
	) {
		for (const name of socialImages) {
			if (name in changes) this.pictures = { ...this.pictures, [name]: pictures[name] };
		}
		this.files = { ...files, ...this.files };
		this.opensX = opensX;
	}
	protected get socialState() {
		const { pictures, files, opensX } = this;
		return { pictures, files, opensX };
	}
	protected readonly pictureChanges = $derived.by((): Partial<Record<SocialImage, AssetUse[]>> =>
		Object.fromEntries(
			socialImages
				.filter((name) => !same(this.pictures[name], this.view[name]))
				.map((name) => [name, this.pictures[name]]),
		),
	);
	learnFiles = (rows: readonly AssetRow[]) => {
		this.files = { ...this.files, ...Object.fromEntries(rows.map((row) => [row.id, row])) };
	};
	setPicture(name: SocialImage, uses: AssetUse[]) {
		this.pictures = { ...this.pictures, [name]: uses };
		this.forget(name);
	}
	pictureBehind(name: SocialImage): { use: AssetUse; source: string } | undefined {
		const social = name === 'x_image' ? this.pictures.social_image[0] : undefined;
		if (social) return { use: social, source: 'From Open Graph' };
		const use = this.pictureAbove(name);
		return use && { use, source: this.aboveName };
	}

	/** The text with its origin, without what stands behind it. */
	private here = (name: string, locale: string) =>
		this.own(name, locale) || this.own(name, this.origin);
	private chain = (name: string) => followedFrom(name).map((one) => one.replace('meta_', ''));

	override behind(name: string, locale: string): string {
		const inherited = locale !== this.origin && this.own(name, this.origin);
		if (inherited) return inherited;
		for (const one of this.chain(name).slice(1)) {
			const text = this.isUsed(one) ? this.here(one, locale) : '';
			if (text) return text;
		}
		return this.above(name, locale);
	}
	/** False for a text that pages do not take now. */
	protected isUsed(_name: string): boolean {
		return true;
	}
	/** Where the text on the screen comes from. */
	sourceOf(name: string, locale: string): string {
		if (this.own(name, locale)) return 'Custom';
		if (this.here(name, locale)) return `Inherited · ${siteName(this.origin)}`;
		const from = this.chain(name)
			.slice(1)
			.find((one) => this.isUsed(one) && this.here(one, locale));
		if (from) return from.startsWith('social_') ? 'From Open Graph' : 'From SEO';
		return this.above(name, locale) ? this.aboveName : 'From SEO';
	}

	/** X says the same as Open Graph. Nothing is stored about it: there are no texts for X then. */
	isXDefault = (locale: string) =>
		!this.opensX &&
		!this.here('x_title', locale) &&
		!this.here('x_description', locale) &&
		this.pictures.x_image.length === 0;
	setXDefault(locale: string, on: boolean) {
		this.opensX = !on;
		if (!on) return;
		for (const name of ['x_title', 'x_description']) {
			for (const one of new Set([locale, this.origin])) {
				if (this.own(name, one) && this.mayEditSocial(one)) this.set(name, one, '');
			}
		}
		if (this.mayShareSocial) this.setPicture('x_image', []);
	}
}
