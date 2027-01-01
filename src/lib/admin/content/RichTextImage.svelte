<script lang="ts">
	import { defaultAlt } from '../../asset-types.ts';
	import type { RichTextImage } from '../../rich-text.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';
	import Button from '../ui/Button.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';

	/** What the chosen picture of a formatted text says. */
	interface Props {
		id: string;
		/** Undefined for a moment when the choice leaves the picture. */
		image: RichTextImage | undefined;
		/** Undefined when it is gone from the library. */
		file: AssetRow | undefined;
		locale: string;
		originLocale: string;
		readonly: boolean;
		onset: (name: 'alt' | 'caption', text: string) => void;
		/** Undefined for a person who does not see the library. */
		onchange: (() => void) | undefined;
		onremove: () => void;
		/** Back to the text. */
		onleave: () => void;
	}
	let {
		id,
		image,
		file,
		locale,
		originLocale,
		readonly,
		onset,
		onchange,
		onremove,
		onleave,
	}: Props = $props();

	const fallback = $derived(file ? defaultAlt(file, locale, originLocale) : '');
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	role="group"
	aria-label="Image {file?.name ?? 'missing file'}"
	class="flex flex-col gap-3 border border-b-0 border-input bg-secondary p-3"
	onkeydown={(event) => {
		if (event.key !== 'Escape') return;
		event.preventDefault();
		event.stopPropagation();
		onleave();
	}}
>
	<div class="flex flex-wrap items-center gap-2">
		<p class="min-w-0 flex-1 truncate font-medium" title={file?.name}>
			{file?.name ?? 'Missing file'}
		</p>
		{#if !readonly}
			{#if onchange}
				<Button variant="outline" size="sm" onclick={onchange}>Change image</Button>
			{/if}
			<Button variant="ghost" size="sm" onclick={onremove}>Remove</Button>
		{/if}
	</div>
	<Field
		id="{id}-alt"
		label="Alt · This entry only"
		hint={fallback ? `File default: ${fallback}` : 'The file has no text of its own'}
	>
		{#snippet children(control)}
			<Input
				{...control}
				bind:value={() => image?.alt ?? '', (next) => onset('alt', next)}
				placeholder={fallback}
				{readonly}
				autocomplete="off"
			/>
		{/snippet}
	</Field>
	<Field id="{id}-caption" label="Caption">
		{#snippet children(control)}
			<Input
				{...control}
				bind:value={() => image?.caption ?? '', (next) => onset('caption', next)}
				{readonly}
				autocomplete="off"
			/>
		{/snippet}
	</Field>
</div>
