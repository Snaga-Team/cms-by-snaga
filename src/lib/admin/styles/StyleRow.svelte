<script lang="ts">
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import SlidersHorizontal from '@lucide/svelte/icons/sliders-horizontal';
	import { propertiesOf, type StyleRow } from '../../style-properties.ts';
	import type { Cell, Design } from './design.svelte.ts';
	import type { SharedStyles } from './shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import StyleControl from './StyleControl.svelte';
	import StyleLabel from './StyleLabel.svelte';

	/** One property, or a few that go together: what it is, where it comes from and how to change it. */
	interface Props {
		design: Design;
		shared: SharedStyles;
		row: StyleRow;
		/** Two of them stand on a line, with the name above. */
		isHalf?: boolean;
		/** Opens the library. Undefined: the person does not see it. */
		onimage: (() => void) | undefined;
	}
	let { design, shared, row, isHalf = false, onimage }: Props = $props();

	const all = $derived(propertiesOf(row));
	const only = $derived(row.isShared ? row.options : undefined);
	const joined = $derived(
		row.parts.map(({ label, properties }) =>
			design.cell(label ? `${row.label}, ${label}` : row.label, properties, only),
		),
	);
	/** Undefined: as the values need it. */
	let wantsEach = $state<boolean>();
	const isEach = $derived(
		row.each !== undefined && (wantsEach ?? joined.some(({ inherited }) => inherited === 'Mixed')),
	);
	const cells = $derived(
		isEach
			? row.each!.map(({ label, property }) =>
					design.cell(`${row.label}, ${label.toLowerCase()}`, [property]),
				)
			: joined,
	);
	const isOwn = $derived(joined.some((cell) => cell.isOwn));
</script>

{#snippet control(cell: Cell)}<StyleControl {design} {shared} {row} {cell} />{/snippet}

{#if isHalf}
	<div class="min-w-0" data-style={row.id}>
		<div class="mb-1 flex h-5 items-center justify-between gap-1">
			<StyleLabel
				{design}
				label={row.label}
				properties={all}
				{isOwn}
				seen={joined[0]!.seen}
				isAbove
			/>
		</div>
		<div class="flex items-start gap-1">{@render control(joined[0]!)}</div>
	</div>
{:else}
	<div class="flex items-start gap-2" data-style={row.id}>
		<StyleLabel {design} label={row.label} properties={all} {isOwn} seen={joined[0]!.seen} />
		<div class={['min-w-0 flex-1', isEach ? 'grid grid-cols-2 gap-2' : 'flex items-start gap-2']}>
			{#each cells as cell (cell.label)}
				{#if isEach}
					<div class="min-w-0">
						<p class="mb-1 text-xs text-muted-foreground first-letter:uppercase" aria-hidden="true">
							{cell.label.split(', ')[1]}
						</p>
						<div class="flex">{@render control(cell)}</div>
					</div>
				{:else}
					{@render control(cell)}
				{/if}
			{/each}
			{#if row.control === 'image' && onimage && !design.readonly}
				<Button variant="outline" size="sm" class="h-8!" onclick={onimage}>Choose</Button>
			{/if}
		</div>
		{#if row.each}
			<Button
				variant="ghost"
				size="icon-sm"
				class="mt-0.5 aria-pressed:border-border aria-pressed:bg-accent"
				aria-label="{row.label}, each one"
				title="Each one"
				aria-pressed={isEach}
				onclick={() => (wantsEach = !isEach)}
			>
				<SlidersHorizontal aria-hidden="true" />
			</Button>
		{/if}
		{#if isOwn && !design.readonly}
			<Button
				variant="ghost"
				size="icon-sm"
				class="mt-0.5 text-brand-secondary"
				aria-label="Reset {row.label}"
				title="Reset"
				onclick={() => design.put(all, null)}
			>
				<RotateCcw aria-hidden="true" />
			</Button>
		{/if}
	</div>
{/if}
