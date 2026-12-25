<script lang="ts">
	import type { Snippet } from 'svelte';
	import { partsOf } from '../../composition.ts';
	import { same, showValue } from '../../merge.ts';
	import { isEmpty } from '../../is-empty.ts';
	import type { Field } from '../../server/blueprints/blueprint-schema.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';

	/** A text of an element with what the origin says above it. */
	interface Props {
		form: DraftForm;
		/** Named by its path. */
		field: Field;
		originLocale: string;
		readonly: boolean;
		/** The control of the translation. */
		children: Snippet;
	}
	let { form, field, originLocale, readonly, children }: Props = $props();

	const path = $derived(field.handle);
	const original = $derived(form.originAt(path));
	const value = $derived(form.read(path));
	const isKept = $derived(path in form.kept && !form.isOutdated(path));
	/** An outdated text has its own way back. */
	const mayReset = $derived(
		!isEmpty(value) && !form.isOutdated(path) && form.follows(partsOf(path).field),
	);
</script>

<div class="flex flex-col gap-2">
	<Caption tracked>
		{originLocale} / Original
	</Caption>
	<p class="max-h-40 overflow-y-auto font-semibold wrap-anywhere whitespace-pre-wrap">
		{showValue(original, form.names)}
	</p>
	{@render children()}
	{#if isKept}
		<p class="flex flex-wrap items-center gap-2 text-muted-foreground">
			Counts as translated after you save.
			<Button
				variant="ghost"
				size="sm"
				aria-label="Undo for {field.label}"
				onclick={() => form.keep(path, false)}
			>
				Undo
			</Button>
		</p>
	{:else if !readonly}
		<div class="flex flex-wrap gap-2 empty:hidden">
			{#if !same(value, original)}
				<Button
					variant="outline"
					size="sm"
					aria-label="Copy original of {field.label}"
					onclick={() => {
						form.set(path, $state.snapshot(original));
						void form.focusField(path);
					}}
				>
					Copy original
				</Button>
			{/if}
			{#if mayReset}
				<Button
					variant="outline"
					size="sm"
					aria-label="Reset translation of {field.label}"
					onclick={() => form.inherit(path)}
				>
					Reset translation
				</Button>
			{/if}
			{#if form.isCopied(path)}
				<Button
					variant="outline"
					size="sm"
					aria-label="Keep {field.label} as the translation"
					onclick={() => form.keep(path, true)}
				>
					Keep as translation
				</Button>
			{/if}
		</div>
	{/if}
</div>
