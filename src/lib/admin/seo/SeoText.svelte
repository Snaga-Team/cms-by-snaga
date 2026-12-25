<script lang="ts">
	import { tick } from 'svelte';
	import type { SeoVariable } from '../../server/seo/seo-types.ts';
	import type { ReviewedForm } from './reviewed-form.svelte.ts';
	import { siteName } from '../access/roles.ts';
	import Button from '../ui/Button.svelte';
	import EffectiveInput from '../ui/EffectiveInput.svelte';
	import Field from '../ui/Field.svelte';
	import OutdatedNote from '../ui/OutdatedNote.svelte';
	import Skeleton from '../ui/Skeleton.svelte';

	/** One text of the settings in one locale, with the one that stands behind it. */
	interface Props {
		form: ReviewedForm;
		name: string;
		label: string;
		locale: string;
		/** Where the text on the screen comes from. */
		source: string | undefined;
		variables: SeoVariable[];
		readonly: boolean;
		/** One line with variables as blocks. */
		isTemplate?: boolean;
		isLong?: boolean;
		hint?: string;
	}
	let {
		form,
		name,
		label,
		locale,
		source,
		variables,
		readonly,
		isTemplate = false,
		isLong = false,
		hint,
	}: Props = $props();

	const originName = $derived(siteName(form.origin));
	const key = $derived(`${name}.${locale}`);
	const own = $derived(form.own(name, locale));
	const late = $derived(form.isOutdated(name, locale));
	const isKept = $derived(form.kept.includes(key));

	async function focus() {
		await tick();
		document.getElementById(`seo-${name}`)?.focus();
	}
	function reset() {
		form.set(name, locale, '');
		void focus();
	}
</script>

<Field
	id="seo-{name}"
	{label}
	mark={late && !isKept
		? { text: 'Outdated', tone: 'warning' }
		: source
			? { text: source, tone: 'muted' }
			: undefined}
	error={form.errors[key]}
	{hint}
>
	{#snippet children(control)}
		{#if late}
			<OutdatedNote
				{label}
				{originName}
				before={form.view.outdated[name]?.[locale] || 'Empty'}
				now={form.own(name, form.origin) || 'Empty'}
				kept={isKept}
				{readonly}
				onkeep={(on) => {
					form.keep(name, locale, on);
					void focus();
				}}
				oninherit={reset}
			/>
		{/if}
		{#if isTemplate}
			<!-- It brings the text editor with it, which the rest of the admin does not need. -->
			{#await import('./TemplateInput.svelte')}
				<Skeleton class="h-10 w-full" />
			{:then { default: TemplateInput }}
				{#key locale}
					<TemplateInput
						{control}
						{label}
						value={own}
						behind={form.behind(name, locale)}
						{variables}
						{readonly}
						onchange={(next) => form.set(name, locale, next)}
					/>
				{/key}
			{:catch}
				<p class="text-danger-text">The editor did not load. Open the page again.</p>
			{/await}
		{:else}
			<EffectiveInput
				{...control}
				lang={locale}
				{isLong}
				bind:value={() => own, (next) => form.set(name, locale, next)}
				behind={form.behind(name, locale)}
				{readonly}
			/>
		{/if}
		{#if own && !readonly && !late}
			<Button
				variant="outline"
				size="sm"
				class="self-start"
				aria-label="Reset {label}"
				onclick={reset}
			>
				{locale === form.origin ? 'Reset' : `Reset to ${originName}`}
			</Button>
		{/if}
	{/snippet}
</Field>
