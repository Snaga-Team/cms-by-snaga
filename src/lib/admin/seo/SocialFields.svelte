<script lang="ts">
	import type { SocialImage } from '../../field-types.ts';
	import type { SeoVariable } from '../../server/seo/seo-types.ts';
	import type { SocialForm } from './social-form.svelte.ts';
	import Field from '../ui/Field.svelte';
	import Switch from '../ui/Switch.svelte';
	import SeoText from './SeoText.svelte';
	import SocialImageInput from './SocialImageInput.svelte';

	/** Texts and the picture for Open Graph, or those for X. The same for the site and a collection. */
	interface Props {
		form: SocialForm;
		network: 'social' | 'x';
		locale: string;
		variables: SeoVariable[];
	}
	let { form, network, locale, variables }: Props = $props();
	const id = $props.id();
	const readonly = $derived(!form.mayEditSocial(locale));
	const name = $derived(network === 'x' ? 'X' : 'Social');
	const image = $derived<SocialImage>(`${network}_image`);
	const behind = $derived(form.pictureBehind(image));
	const isDefault = $derived(network === 'x' && form.isXDefault(locale));
</script>

{#if network === 'x'}
	<label class="flex w-fit cursor-pointer items-center gap-2" for="{id}-default">
		<Switch
			id="{id}-default"
			bind:checked={() => isDefault, (on) => form.setXDefault(locale, on)}
			disabled={readonly}
		/>
		Use default social metadata
	</label>
{/if}
{#if !isDefault}
	{#each [['title', false], ['description', true]] as const as [part, isLong] (part)}
		{const text = $derived(`${network}_${part}`)}
		{const source = $derived(form.sourceOf(text, locale))}
		<SeoText
			{form}
			name={text}
			label="{name} {part}"
			{locale}
			{source}
			isTemplate={!isLong}
			{isLong}
			hint={isLong && !form.own(text, locale) && !form.behind(text, locale)
				? 'Empty: each page uses its own description.'
				: undefined}
			{variables}
			{readonly}
		/>
	{/each}
	<Field
		id="seo-{image}"
		label="{name} image"
		mark={form.pictures[image].length > 0
			? { text: 'Custom', tone: 'muted' }
			: behind
				? { text: behind.source, tone: 'muted' }
				: undefined}
		hint="1200 × 630 px, for pages that have no picture of their own."
		error={form.errors[image]}
	>
		{#snippet children(control)}
			{const file = $derived(behind && form.files[behind.use.asset])}
			<SocialImageInput
				label="{name} image"
				bind:value={
					() => form.pictures[image],
					(next) => form.setPicture(image, (next ?? []) as (typeof form.pictures)[SocialImage])
				}
				behind={file && { file, crop: behind!.use.crop }}
				files={form.files}
				seesLibrary={form.view.seesLibrary}
				readonly={!form.mayShareSocial}
				onfiles={form.learnFiles}
				{control}
			/>
		{/snippet}
	</Field>
{/if}
