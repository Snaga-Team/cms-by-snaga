<script lang="ts">
	import { Plus } from '@lucide/svelte';
	import type { FromPage } from '../../preview/messages.ts';
	import type { PropState } from '../../translated-page.ts';
	import { distances, scaled } from './canvas.ts';
	import { iconOfComponent, type ChosenElement, type translationOf } from './elements.ts';
	import type { Structure } from './structure.svelte.ts';

	/**
	 * What lies over the page: frames of the chosen and the pointed element, their names, distances
	 * and marks of a translation.
	 */
	interface Props {
		/** Where these are on the page. */
		places: Extract<FromPage, { type: 'view' }>;
		/** What the overlay says about each element of the page. */
		translations: Map<string, NonNullable<ReturnType<typeof translationOf>>>;
		chosen: ChosenElement | undefined;
		selected: string | undefined;
		label: string | undefined;
		structure: Structure;
		scale: number;
		isCanvas: boolean;
		mayArrange: boolean;
		/** Text is typed on the page. */
		isWriting: boolean;
		/** The editor of a formatted text stands there, where the name would be. */
		hasEditor: boolean;
	}
	let {
		places,
		translations,
		chosen,
		selected,
		label,
		structure,
		scale,
		isCanvas,
		mayArrange,
		isWriting,
		hasEditor,
	}: Props = $props();

	const box = $derived(places.selected[0]);
	const others = $derived(places.selected.slice(1));
	const hovered = $derived(places.hovered[0]);
	const marked = $derived(places.marked);
	const isMeasuring = $derived(places.isMeasuring);
	const ChosenIcon = $derived(chosen && iconOfComponent(chosen.node.component));

	const tones: Record<PropState, { line: string; tag: string }> = {
		outdated: {
			line: 'outline-warning',
			tag: 'bg-warning-subtle text-warning-subtle-foreground',
		},
		missing: {
			line: 'outline-destructive',
			tag: 'bg-destructive-subtle text-destructive-subtle-foreground',
		},
		translated: {
			line: 'outline-success',
			tag: 'bg-success-subtle text-success-subtle-foreground',
		},
		inherited: { line: 'outline-input', tag: 'bg-secondary text-secondary-foreground' },
		origin: { line: 'outline-input', tag: 'bg-secondary text-secondary-foreground' },
	};

	const corners = ['-top-1 -left-1', '-top-1 -right-1', '-bottom-1 -left-1', '-bottom-1 -right-1'];
	const tag =
		'bg-brand-secondary font-semibold text-xs whitespace-nowrap text-brand-secondary-foreground';
</script>

<div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
	{#each marked as { path, box } (path)}
		{const found = $derived(translations.get(path))}
		{#if found}
			{const Icon = $derived(found.icon)}
			<div
				data-translation={found.state}
				class={['absolute outline outline-dashed', tones[found.state].line]}
				style={scaled(box, scale)}
			>
				<!-- The frame of the chosen element has its name on the left. -->
				<span
					class={[
						'absolute top-0 right-0 flex h-5 items-center gap-1 px-1 text-xs whitespace-nowrap',
						tones[found.state].tag,
					]}
				>
					<Icon class="size-3" />
					{found.label}
				</span>
			</div>
		{/if}
	{/each}
	{#if hovered}
		<div class="absolute outline outline-brand-secondary" style={scaled(hovered, scale)}></div>
	{/if}
	{#each others as other, index (index)}
		<div class="absolute outline-2 outline-brand-secondary" style={scaled(other, scale)}></div>
	{/each}
	{#if box}
		<div
			data-selected
			class="absolute outline-2 outline-brand-secondary"
			style={scaled(box, scale)}
		>
			{#each corners as corner (corner)}
				<span class={['absolute size-1.5 border border-brand-secondary bg-white', corner]}></span>
			{/each}
			{#if label && !hasEditor}
				{const isMovable = $derived(
					chosen !== undefined && mayArrange && structure.mayArrange(chosen.field),
				)}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<span
					draggable={isMovable}
					ondragstart={(event) => {
						if (!chosen || !structure.start({ path: chosen.path }, selected)) {
							return event.preventDefault();
						}
						event.dataTransfer?.setData('text/plain', label);
					}}
					ondragend={structure.cancel}
					class={[
						isMovable && 'pointer-events-auto cursor-move',
						'absolute -left-0.5 flex h-5.5 items-center gap-1 px-1.5',
						tag,
						box.y * scale < 24 ? 'top-0' : 'bottom-full mb-0.5',
					]}
				>
					{#if ChosenIcon}<ChosenIcon class="size-3.5" />{/if}
					{label}
				</span>
			{/if}
		</div>
		{#if chosen && isCanvas && !isWriting && mayArrange && structure.mayArrange(chosen.field)}
			<!-- Below the frame, so that it does not cover a short text. From the keyboard it is A. -->
			<div class="absolute" style={scaled(box, scale)}>
				{#if structure.adding?.target}
					<span class="absolute inset-x-0 top-full h-0.5 bg-primary"></span>
				{/if}
				<button
					type="button"
					tabindex="-1"
					title="Add an element here"
					class="pointer-events-auto absolute top-full left-1/2 flex size-6 -translate-x-1/2 cursor-pointer items-center justify-center bg-primary text-primary-foreground hover:bg-primary-hover"
					onclick={() => structure.addAfter(chosen.path)}
				>
					<Plus class="size-4" />
				</button>
			</div>
		{/if}
		{#if isMeasuring && hovered}
			{#each distances(box, hovered) as { box: line, length }, index (index)}
				<div class="absolute outline outline-brand-secondary" style={scaled(line, scale)}>
					<span class={['absolute top-1/2 left-1/2 -translate-1/2 px-1.5 font-mono', tag]}>
						{Math.round(length)} px
					</span>
				</div>
			{/each}
		{/if}
	{/if}
</div>
