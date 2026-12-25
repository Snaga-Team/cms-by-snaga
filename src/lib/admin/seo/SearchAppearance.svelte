<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import { assetUses } from '../../asset-types.ts';
	import { followedFrom, SOCIAL, type SocialImage } from '../../field-types.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { PageSeo } from '../../server/content/content-types.ts';
	import Disclosure from '../ui/Disclosure.svelte';
	import Switch from '../ui/Switch.svelte';
	import TitleNote from '../ui/TitleNote.svelte';
	import DraftInputs from '../content/DraftInputs.svelte';
	import type { Behind } from '../content/EntryField.svelte';
	import EntryIndexing from './EntryIndexing.svelte';
	import PagePreviews, { type PreviewView } from './PagePreviews.svelte';

	/** What an entry says to search engines and to social networks, with how they can show it. */
	type Props = ComponentProps<typeof DraftInputs> & {
		seo: PageSeo | undefined;
		/** Fields for social networks. */
		social: Field[];
		/** An entry also has a canonical URL and its own visibility. */
		hasAdvanced: boolean;
	};
	let { form, seo, social, hasAdvanced, ...rest }: Props = $props();
	const id = $props.id();
	let isMobile = $state(false);
	let view = $state<PreviewView>('search');

	const textOf = (value: unknown) => (typeof value === 'string' ? value : '');
	const nameOf: Record<string, string> = { meta: 'SEO', social: 'Social' };
	/** The field itself, then those that it repeats, then what the settings give. */
	function found(handle: string, isOwn: boolean): Behind {
		const inherited = textOf(form.originAt(handle));
		const own = isOwn ? textOf(form.values[handle]) : '';
		if (own || inherited) return { text: own || inherited, source: form.originName };
		for (const one of followedFrom(handle).slice(1)) {
			const text = textOf(form.values[one]) || textOf(form.originAt(one));
			if (text) return { text, source: nameOf[one.split('_')[0]!]! };
		}
		const name = handle as keyof PageSeo['general'];
		const source = seo?.sources[name] === 'owner' ? 'Collection' : 'Site';
		return { text: seo?.general[name] ?? '', source };
	}
	function pictureOf(handle: SocialImage, isOwn: boolean): Behind {
		const next = handle === 'x_image' ? (['social_image'] as const) : [];
		const list = [
			...(isOwn ? [{ value: form.values[handle], source: '' }] : []),
			{ value: form.originAt(handle), source: form.originName },
			...next.flatMap((one) => [
				{ value: form.values[one], source: 'Social' },
				{ value: form.originAt(one), source: 'Social' },
			]),
		];
		for (const { value, source } of list) {
			const [use] = assetUses(value);
			const file = use && form.files[use.asset];
			// The site leaves out a file that is gone too.
			if (file) return { text: file.name, source, picture: { file, crop: use.crop } };
		}
		const general = seo?.cards?.[handle === 'x_image' ? 'x' : 'social'];
		const source = general?.source === 'owner' ? 'Collection' : 'Site';
		return { text: general?.file.name ?? '', source, picture: general };
	}
	const behind = ({ handle }: Field): Behind | undefined =>
		handle === 'social_image' || handle === 'x_image'
			? pictureOf(handle, false)
			: seo || form.originAt(handle)
				? found(handle, false)
				: undefined;
	const shown = (handle: string) => found(handle, true).text;
	const cardOf = (name: 'social' | 'x') => ({
		title: shown(`${name}_title`),
		description: shown(`${name}_description`),
		image: pictureOf(`${name}_image`, true).picture,
	});
	const title = $derived(shown('meta_title'));

	const isFilled = ({ handle }: Field) =>
		[form.values[handle], form.originAt(handle)].some(
			(value) => textOf(value) !== '' || assetUses(value).length > 0,
		);
	const forX = $derived(social.filter(({ handle }) => handle.startsWith('x_')));
	const forAll = $derived(social.filter((field) => !forX.includes(field)));
	const isWrong = $derived(
		form.errors.some((error) => social.some(({ handle }) => handle === error.handle)),
	);
	const isOpen = $derived(form.opened.has(SOCIAL));
	/** The person wants to say something else on X, but has not written it yet. */
	let opensX = $state(false);
	const isXDefault = $derived(!opensX && !forX.some(isFilled));
	function setXDefault(on: boolean) {
		opensX = !on;
		if (on) for (const { handle } of forX) form.set(handle, undefined);
	}
	const isFixed = $derived(rest.readonly || !form.mayEdit || !form.ready);
</script>

<div class="@container">
	<div class="grid items-start gap-5 @2xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
		<section class="flex flex-col gap-6 border p-5" aria-labelledby="{id}-search">
			<h2 id="{id}-search" class="text-base font-semibold">Search appearance</h2>
			<DraftInputs {form} {behind} {...rest} />
			<TitleNote {title} onmobile={() => ((view = 'search'), (isMobile = true))} />
			{#if social.length > 0}
				{const isShown = $derived(isOpen || isWrong)}
				<div class="border-y">
					<h2>
						<Disclosure
							open={isShown}
							aria-controls="{id}-social"
							onclick={() => {
								if (isShown) return void form.opened.delete(SOCIAL);
								form.opened.add(SOCIAL);
								if (view === 'search') view = 'social';
							}}
						>
							Social sharing
							{#if social.some(isFilled)}
								<span class="font-normal text-muted-foreground">· Custom</span>
							{/if}
						</Disclosure>
					</h2>
					<div id="{id}-social" class="flex flex-col gap-6 pt-3 pb-5" hidden={!isShown}>
						<DraftInputs {form} {behind} {...rest} fields={forAll} />
						<label class="flex w-fit cursor-pointer items-center gap-2" for="{id}-x">
							<Switch id="{id}-x" bind:checked={() => isXDefault, setXDefault} disabled={isFixed} />
							Use default social metadata for X
						</label>
						{#if !isXDefault}<DraftInputs {form} {behind} {...rest} fields={forX} />{/if}
					</div>
				</div>
			{/if}
			{#if hasAdvanced}
				<EntryIndexing {form} seo={seo?.indexing} readonly={isFixed} />
			{/if}
		</section>
		<section class="flex flex-col gap-4 border p-5" aria-labelledby="{id}-preview">
			<h2 id="{id}-preview" class="text-base font-semibold">Preview</h2>
			{#if seo}
				<PagePreviews
					search={{
						siteName: seo.siteName,
						address: seo.address,
						title,
						description: shown('meta_description'),
					}}
					cards={{ social: cardOf('social'), x: cardOf('x') }}
					card={seo.cards?.card ?? 'summary_large_image'}
					bind:view
					bind:isMobile
				/>
			{:else}
				<p class="text-muted-foreground">Open an entry to see its result.</p>
			{/if}
		</section>
	</div>
</div>
