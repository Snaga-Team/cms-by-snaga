import { toast } from 'svelte-sonner';
import { same } from '../../merge.ts';
import { indexSettings, isIndexSetting } from '../../indexing.ts';
import { isSiteSchema, siteSchemaNames, type SiteSchemaName } from '../../schema-names.ts';
import type { SchemaMap } from '../../server/seo/structured-data-types.ts';
import { connected } from './schema-map.ts';
import type { IndexingView, SeoSettingsView } from '../../server/seo/seo-types.ts';
import type { SeoChanges } from '../../server/seo/seo-changes.ts';
import type { AssetUse } from '../../asset-types.ts';
import type { SocialImage } from '../../field-types.ts';
import type { XCard } from '../../server/seo/seo-settings.ts';
import type { LeaseView } from '../../server/templates/templates-types.ts';
import { api } from '../api.ts';
import { EditorLease } from '../templates/lease.svelte.ts';
import { adoptTexts, flatTexts } from '../localized.ts';
import { SocialForm } from './social-form.svelte.ts';

const services = [
	{ name: 'google-site-verification', label: 'Google Search Console' },
	{ name: 'msvalidate.01', label: 'Bing Webmaster Tools' },
] as const;

interface Proof {
	id: number;
	name: string;
	content: string;
	/** Of a service that always has its place in the form. */
	label?: string;
}
let ids = 0;
/** The known services first, also empty ones. */
function proofsOf(stored: SeoSettingsView['verification']): Proof[] {
	const rest = [...stored];
	const known = services.map(({ name, label }) => {
		const at = rest.findIndex((one) => one.name === name);
		const content = at < 0 ? '' : rest.splice(at, 1)[0]!.content;
		return { id: ids++, name, content, label };
	});
	return [...known, ...rest.map((one) => ({ id: ids++, ...one }))];
}
const filled = (proofs: readonly Proof[]) =>
	proofs.filter(({ name, content, label }) => content.trim() || (!label && name.trim()));
const plain = (proofs: readonly Proof[]) =>
	filled(proofs).map(({ name, content }) => ({ name, content }));

const names = {
	site_name: 'site name',
	title: 'title template',
	description: 'default description',
	description_fallback: 'use of the default description',
	favicon: 'favicon',
	verification: 'site verification',
	social_title: 'social title',
	social_description: 'social description',
	social_image: 'social image',
	x_title: 'X title',
	x_description: 'X description',
	x_image: 'X image',
	x_card: 'X card type',
	x_account: 'X account',
	index: 'indexing of the site',
	follow: 'following of links',
	image_index: 'image indexing',
	snippets: 'snippets',
	image_preview: 'size of image previews',
	hreflang: 'hreflang tags',
	default_locale: 'default version',
	hreflang_exclude: 'locales in hreflang tags',
	sitemap: 'sitemap',
	sitemap_exclude: 'content of the sitemap',
	robots: 'rules of robots.txt',
	organization: 'Organization',
	website: 'WebSite',
};
type Indexing = Pick<IndexingView, (typeof indexSettings)[number]>;
const indexingOf = (view: SeoSettingsView) =>
	Object.fromEntries(
		indexSettings.map((name) => [name, view.indexing[name]]),
	) as unknown as Indexing;

/** The tab with this part of the settings. */
export const tabOf = (part: string): SharedTab =>
	isSiteSchema(part)
		? 'structured-data'
		: isIndexSetting(part)
			? 'indexing'
			: /^(social|x)_/.test(part)
				? 'social'
				: 'general';
/** Tabs whose settings are saved together. */
export type SharedTab = 'general' | 'social' | 'indexing' | 'structured-data';

/** The settings of SEO in the hands of a person. One for all tabs of the section. */
export class SeoForm extends SocialForm<SeoSettingsView> {
	readonly lease: EditorLease | undefined;
	fallback = $state(false);
	favicon = $state.raw<{ asset: string }[]>([]);
	proofs = $state.raw<Proof[]>([]);
	card = $state<XCard>('summary_large_image');
	account = $state('');
	indexing = $state.raw<Indexing>()!;
	/** Sources by property. */
	maps = $state.raw<Record<SiteSchemaName, SchemaMap>>({ organization: {}, website: {} });
	/** On the screen, for all tabs. */
	locale = $state('');
	protected readonly aboveName = 'From SEO';
	constructor(view: SeoSettingsView, lease: LeaseView | undefined) {
		super('seo/settings', view.sites[0]!.locale);
		this.start(view);
		const { locales, social } = view.may;
		this.locale = locales[0] ?? social.locales[0] ?? this.origin;
		if (!lease) return;
		this.lease = new EditorLease('seo/settings/lease', lease, async (next, before) => {
			if (next.isMine === before.isMine) return;
			const result = await api('GET', 'seo/settings');
			if (result.ok) this.adopt(result.data);
			if (next.isMine) toast.success('You can edit now');
		});
		addEventListener('pagehide', this.lease.onpagehide);
	}
	close = () => {
		if (!this.lease) return;
		removeEventListener('pagehide', this.lease.onpagehide);
		this.lease.close();
	};

	protected override start(view: SeoSettingsView) {
		super.start(view);
		this.fallback = view.description_fallback;
		this.favicon = view.favicon;
		this.proofs = proofsOf(view.verification);
		this.card = view.x_card;
		this.account = view.x_account;
		this.indexing = indexingOf(view);
		this.maps = { organization: view.organization, website: view.website };
	}
	protected override adopt(view: SeoSettingsView) {
		const { texts = {}, ...shared } = this.changes;
		if (!this.dirty) return this.start(view);
		const theirs = flatTexts(view.texts);
		const merged = adoptTexts(this.base, this.values, theirs);
		const { fallback, favicon, proofs, card, account, indexing, maps, socialState } = this;
		this.start(view);
		this.values = merged.values;
		if ('description_fallback' in shared) this.fallback = fallback;
		if ('favicon' in shared) this.favicon = favicon;
		if ('verification' in shared) this.proofs = proofs;
		if ('x_card' in shared) this.card = card;
		if ('x_account' in shared) this.account = account;
		const mine = Object.entries(indexing).filter(([name]) => name in shared);
		this.indexing = { ...this.indexing, ...Object.fromEntries(mine) };
		for (const name of siteSchemaNames) {
			if (name in shared) this.maps = { ...this.maps, [name]: maps[name] };
		}
		this.keepPictures(socialState, shared);
		if (Object.keys(texts).length > 0) this.errors = merged.clashes;
	}

	private readonly indexChanges = $derived.by((): Partial<Indexing> => {
		const now = { ...this.indexing, robots: this.indexing.robots.trim() };
		const before = indexingOf(this.view);
		return Object.fromEntries(
			indexSettings
				.filter((name) => !same(now[name], before[name]))
				.map((name) => [name, now[name]]),
		);
	});
	readonly changes = $derived.by((): SeoChanges => {
		const { view, texts } = this;
		const verification = plain(this.proofs);
		return {
			...(Object.keys(texts).length > 0 && { texts }),
			...(this.fallback !== view.description_fallback && { description_fallback: this.fallback }),
			...(!same(this.favicon, view.favicon) && { favicon: this.favicon }),
			...(!same(verification, plain(proofsOf(view.verification))) && { verification }),
			...this.pictureChanges,
			...(this.card !== view.x_card && { x_card: this.card }),
			...(this.account.trim() !== view.x_account && { x_account: this.account.trim() }),
			...this.indexChanges,
			...Object.fromEntries(
				siteSchemaNames
					.filter((name) => !same(this.maps[name], view[name]))
					.map((name) => [name, this.maps[name]]),
			),
		};
	});
	readonly isMine = $derived.by(() => this.lease?.view.isMine === true);
	readonly mayShare = $derived.by(() => this.isMine && this.view.may.shared);
	mayEdit = (locale: string) => this.isMine && this.view.may.locales.includes(locale);

	mayEditSocial = (locale: string) => this.isMine && this.view.may.social.locales.includes(locale);
	readonly mayShareSocial = $derived.by(() => this.isMine && this.view.may.social.shared);

	readonly mayIndex = $derived.by(() => this.isMine && this.view.may.indexing);
	setIndexing<Name extends keyof Indexing>(name: Name, value: Indexing[Name]) {
		// The order of a list says nothing.
		const next = Array.isArray(value) ? value.toSorted() : value;
		this.indexing = { ...this.indexing, [name]: next };
		this.forget(name);
	}

	readonly mayMap = $derived.by(() => this.isMine && this.view.may.schemas);
	setSource(name: SiteSchemaName, property: string, source: string) {
		this.maps = {
			...this.maps,
			[name]: connected({ ...this.maps[name], [property]: source }),
		};
		this.forgetArea(name);
	}

	protected override above(name: string, locale: string): string {
		const { behind } = this.view;
		if (name.endsWith('title')) return behind.title[locale]!;
		if (name === 'site_name') return behind.site_name[locale]!;
		return this.isUsed('description') || name === 'description' ? behind.description[locale]! : '';
	}
	protected override isUsed(name: string): boolean {
		return name !== 'description' || this.fallback;
	}
	override pictureAbove(_name: SocialImage): AssetUse | undefined {
		return undefined;
	}
	setProof(id: number, part: 'name' | 'content', text: string) {
		this.proofs = this.proofs.map((one) => (one.id === id ? { ...one, [part]: text } : one));
		this.forget(`proof.${id}`);
	}
	addProof(): number {
		const id = ids++;
		this.proofs = [...this.proofs, { id, name: '', content: '' }];
		return id;
	}
	removeProof(id: number) {
		this.proofs = this.proofs.filter((one) => one.id !== id);
	}
	/** Empties what the person may change here. It is saved like any other change. */
	reset(locale: string) {
		for (const name of ['site_name', 'title', 'description'] as const) this.set(name, locale, '');
		if (locale !== this.origin || !this.mayShare) return;
		this.fallback = false;
		this.favicon = [];
	}

	protected override keyOf(area: string, at: string | undefined): string {
		if (area === 'verification') return `proof.${filled(this.proofs)[Number(at)]?.id}`;
		return at ? `${area}.${at}` : area;
	}
	protected override onlocked() {
		void this.lease?.act('hold');
	}
	readonly #parts = $derived.by(() => {
		const { texts = {}, ...shared } = this.changes;
		return [...Object.keys(texts), ...Object.keys(shared)];
	});
	readonly changed = $derived.by(() =>
		this.#parts.map((part) => names[part as keyof typeof names]),
	);
	/** Tabs with something that is not saved. */
	readonly editedTabs = $derived.by(
		() => new Set([...this.#parts, ...this.kept].map((part) => tabOf(part))),
	);
}
