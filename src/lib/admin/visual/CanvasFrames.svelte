<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { PAGE_BODY } from '../../composition.ts';
	import type { FromPage } from '../../preview/messages.ts';
	import type { PropState } from '../../translated-page.ts';
	import AnchorLines from './AnchorLines.svelte';
	import { distances, scaled } from './canvas.ts';
	import ElementIcon from './ElementIcon.svelte';
	import { lookOf, type ChosenElement, type translationOf } from './elements.ts';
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
		/** Images without a picture, by their paths. */
		pictures: ReadonlyMap<string, unknown>;
		onpicture: (path: string) => void;
		onselect: (path: string) => void;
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
		pictures,
		onpicture,
		onselect,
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

	const isPage = $derived(chosen?.node.component === PAGE_BODY);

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

	/** Empty containers with enough room for a button. */
	const waiting = $derived(
		places.empty.filter(({ path, box, cells }) => {
			const { width, height } = cells[0] ?? box;
			return (
				Math.min(width, height) * scale >= 28 &&
				mayArrange &&
				structure.mayArrange(structure.fieldNear(path))
			);
		}),
	);

	/** The nearest elements around the chosen one, the outermost first. */
	const parents = $derived(isCanvas && mayArrange ? (chosen?.parents.slice(-3) ?? []) : []);
	/** The chosen element whose parents are listed at its name. */
	let parentsOf = $state<string>();
	$effect(() => {
		if (parentsOf !== selected) parentsOf = undefined;
	});
	/** Height of a name with the space after it. */
	const TAG = 24;

	const corners = ['-top-1 -left-1', '-top-1 -right-1', '-bottom-1 -left-1', '-bottom-1 -right-1'];
	const tag =
		'bg-brand-secondary font-semibold text-xs whitespace-nowrap text-brand-secondary-foreground';
</script>

<div class="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
	{#each places.empty as { path, box, cells } (path)}
		<div
			data-empty
			class="absolute outline -outline-offset-1 outline-brand-secondary/40"
			style={scaled(box, scale)}
		></div>
		{#each cells as cell, index (index)}
			<div
				data-cell
				class="absolute outline -outline-offset-1 outline-brand-secondary/60 outline-dashed"
				style={scaled(cell, scale)}
			></div>
		{/each}
	{/each}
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
	<AnchorLines anchors={places.anchors} {scale} {onselect} />
	{#if hovered}
		<div class="absolute outline outline-brand-secondary" style={scaled(hovered, scale)}></div>
	{/if}
	{#each others as other, index (index)}
		<div class="absolute outline-2 outline-brand-secondary" style={scaled(other, scale)}></div>
	{/each}
	{#if isCanvas && !isWriting}
		{#each waiting as { path, box, cells } (path)}
			<!-- The first element of a grid goes to its first cell. From the keyboard it is A. -->
			<div class="absolute flex items-center justify-center" style={scaled(cells[0] ?? box, scale)}>
				<button
					type="button"
					tabindex="-1"
					title="Add an element inside"
					class="pointer-events-auto flex size-6 cursor-pointer items-center justify-center border border-brand-secondary/40 bg-card text-card-foreground hover:bg-secondary"
					onclick={() => structure.addInside(path)}
				>
					<Plus class="size-4" />
				</button>
			</div>
		{/each}
		{#each marked.filter(({ path }) => pictures.has(path)) as { path, box } (path)}
			{#if box.width * scale >= 120 && box.height * scale >= 32}
				<div class="absolute flex items-center justify-center" style={scaled(box, scale)}>
					<button
						type="button"
						tabindex="-1"
						class="pointer-events-auto h-8 cursor-pointer border bg-card px-3 text-xs font-semibold text-card-foreground hover:bg-secondary"
						onclick={() => onpicture(path)}
					>
						Choose image
					</button>
				</div>
			{/if}
		{/each}
	{/if}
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
					chosen !== undefined && !isPage && mayArrange && structure.mayArrange(chosen.field),
				)}
				{const isInside = $derived(box.y * scale < TAG)}
				{const goesDown = $derived(box.y * scale < TAG * (parents.length + 1))}
				<div class={['absolute -left-0.5', isInside ? 'top-0' : 'bottom-full mb-0.5']}>
					{#if parentsOf === selected && parents.length > 0}
						<!-- The outermost is the farthest from the name. From the keyboard it is Esc. -->
						<div
							data-parents
							class={[
								'absolute left-0 z-1 flex items-start gap-0.5',
								goesDown ? 'top-full flex-col-reverse pt-0.5' : 'bottom-full flex-col pb-0.5',
							]}
						>
							{#each parents as { path, label, component } (path)}
								<button
									type="button"
									tabindex="-1"
									class={[
										'pointer-events-auto flex h-5.5 cursor-pointer items-center gap-1 px-1.5 hover:bg-brand-secondary-hover',
										tag,
									]}
									onclick={() => {
										parentsOf = undefined;
										onselect(path);
									}}
								>
									{#if chosen}
										<ElementIcon
											look={lookOf(chosen.field.components, component)}
											class="size-3.5"
										/>
									{/if}
									{label}
								</button>
							{/each}
						</div>
					{/if}
					<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
					<span
						draggable={isMovable}
						title={parents.length > 0 ? 'Show the elements around it' : undefined}
						onclick={() => (parentsOf = parentsOf === selected ? undefined : selected)}
						ondragstart={(event) => {
							if (!chosen || !structure.start({ path: chosen.path }, selected)) {
								return event.preventDefault();
							}
							parentsOf = undefined;
							event.dataTransfer?.setData('text/plain', label);
						}}
						ondragend={structure.cancel}
						class={[
							parents.length > 0 && 'pointer-events-auto cursor-pointer',
							isMovable && 'pointer-events-auto cursor-move',
							'flex h-5.5 items-center gap-1 px-1.5',
							tag,
						]}
					>
						{#if chosen}
							<ElementIcon
								look={lookOf(chosen.field.components, chosen.node.component)}
								class="size-3.5"
							/>
						{/if}
						{label}
					</span>
				</div>
			{/if}
		</div>
		{#if chosen && !isPage && isCanvas && !isWriting && mayArrange && structure.mayArrange(chosen.field) && !waiting.some(({ path }) => path === chosen.path)}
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
