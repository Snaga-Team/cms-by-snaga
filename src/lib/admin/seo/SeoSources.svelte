<script lang="ts">
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import { tick } from 'svelte';
	import type { SeoDefaultsForm, SourceList, SourceRow } from './seo-defaults.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Select from '../ui/Select.svelte';

	/** Where descriptions or social images come from. The first source that is not empty is used. */
	interface Props {
		form: SeoDefaultsForm;
		list: SourceList;
		readonly: boolean;
	}
	let { form, list, readonly }: Props = $props();
	const { view } = $derived(form);
	const sources = $derived(form.sources[list]);
	const choices = $derived(list === 'images' ? view.imageChoices : view.choices);
	const labelOf = (value: string) => choices.find((one) => one.value === value)?.label ?? value;
	const isMissing = (value: string) => value !== '' && !choices.some((one) => one.value === value);
	const free = $derived(
		choices.filter((choice) => !sources.some(({ value }) => value === choice.value)),
	);

	let dragged = $state<number>();
	/** The order at the start of a drag. */
	let former: SourceRow[] = [];
	let said = $state('');

	async function focus(id: string) {
		await tick();
		document.getElementById(id)?.focus();
	}
	function move(id: number, to: number) {
		if (to < 0 || to >= sources.length) return;
		form.moveSource(list, id, to);
		const { value } = form.sources[list][to]!;
		said = `${value ? labelOf(value) : 'Source'} is ${to + 1} of ${sources.length}`;
		void focus(`seo-move-${id}`);
	}
	function onkeydown(event: KeyboardEvent, id: number, index: number) {
		if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
		event.preventDefault();
		move(id, index + (event.key === 'ArrowUp' ? -1 : 1));
	}
</script>

<div class="flex flex-col gap-2" role="group" aria-labelledby="seo-sources-{list}">
	{#if list === 'images'}
		<h3 id="seo-sources-images" class="font-medium">Social image sources</h3>
		<p class="text-muted-foreground">
			An image of its own always goes first. Then the first of these fields with an image is used,
			then the image below, and at last the one of the site.
		</p>
	{:else}
		<h3 id="seo-sources-description" class="font-medium">Description fallback</h3>
		<p class="text-muted-foreground">
			A description of its own always goes first. Then the first of these with a text is used{view.hasFallback
				? ', and at last the default description of the site'
				: ''}.
		</p>
	{/if}
	{#if sources.length > 0}
		<ol class="flex flex-col gap-3">
			{#each sources as { id, value }, index (id)}
				{const error = $derived(
					form.errors[`source.${id}`] ??
						(isMissing(value) ? 'The blueprint no longer has this field' : undefined),
				)}
				<li
					class={dragged === id ? 'opacity-50' : undefined}
					ondragover={(event) => {
						if (dragged === undefined) return;
						event.preventDefault();
						if (dragged !== id) form.moveSource(list, dragged, index);
					}}
					ondrop={(event) => {
						if (dragged === undefined) return;
						event.preventDefault();
						dragged = undefined;
					}}
				>
					<div class="flex items-center gap-2">
						{#if !readonly}
							<!-- Not a button: Firefox does not drag buttons. -->
							<span
								id="seo-move-{id}"
								role="button"
								tabindex="0"
								draggable="true"
								aria-label="Move source {index + 1}"
								title="Drag to move, or use the arrow keys"
								class="flex size-8 shrink-0 cursor-grab items-center justify-center border hover:bg-accent"
								ondragstart={(event) => {
									former = sources;
									dragged = id;
									// Firefox drags nothing without data.
									event.dataTransfer?.setData('text/plain', labelOf(value));
								}}
								ondragend={() => {
									// Let go outside of the list.
									if (dragged !== undefined) form.sources = { ...form.sources, [list]: former };
									dragged = undefined;
								}}
								onkeydown={(event) => onkeydown(event, id, index)}
							>
								<GripVertical class="size-4" aria-hidden="true" />
							</span>
						{/if}
						<Caption verbatim as="span" aria-hidden="true">
							{String(index + 1).padStart(2, '0')}
						</Caption>
						<Select
							id="seo-source-{id}"
							bind:value={() => value, (next) => form.setSource(list, id, next)}
							options={choices.filter((one) => one.value === value || free.includes(one))}
							placeholder="Choose a source"
							disabled={readonly}
							aria-label="Source {index + 1}"
							{...error
								? { 'aria-invalid': true, 'aria-describedby': `seo-source-${id}-error` }
								: {}}
							class="min-w-0 flex-1"
						/>
						{#if !readonly}
							<Button
								variant="ghost"
								size="icon"
								aria-label="Remove source {index + 1}"
								onclick={() => {
									form.removeSource(list, id);
									void focus(`seo-add-${list}`);
								}}
							>
								<X aria-hidden="true" />
							</Button>
						{/if}
					</div>
					{#if error}
						<p id="seo-source-{id}-error" class="mt-1 text-danger-text">{error}</p>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}
	<p class="sr-only" role="status">{said}</p>
	{#if choices.length === 0}
		<p class="text-muted-foreground">
			The blueprint has no {list === 'images' ? 'fields with images' : 'text fields'} to use.
		</p>
	{:else if !readonly}
		<!-- It stays in place, so that the focus has where to go. -->
		<Button
			id="seo-add-{list}"
			variant="outline"
			class="self-start aria-disabled:cursor-default aria-disabled:opacity-50"
			aria-disabled={free.length === 0}
			onclick={() => free.length > 0 && void focus(`seo-source-${form.addSource(list)}`)}
		>
			<Plus aria-hidden="true" />
			Add fallback
		</Button>
	{/if}
</div>
