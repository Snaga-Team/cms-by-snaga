<script lang="ts">
	import type { StyleRow } from '../../style-properties.ts';
	import type { Design } from './design.svelte.ts';
	import StyleLabel from './StyleLabel.svelte';
	import StyleToggles from './StyleToggles.svelte';

	/** Where the elements inside stand: a square of nine places, and every other way next to it. */
	interface Props {
		design: Design;
		/** Up and down in a row, or in the cells of a grid. */
		align: StyleRow;
		/** Along the row, or across the cells of a grid. */
		justify: StyleRow;
		isGrid: boolean;
	}
	let { design, align, justify, isGrid }: Props = $props();

	const places = ['flex-start', 'center', 'flex-end'];
	/** What the browser does when the site says nothing. */
	const plain = (value: string, normal: string) =>
		/^(normal|legacy|auto|)$/.test(value)
			? normal
			: value.replace(/^(start|left)$/, 'flex-start').replace(/^(end|right)$/, 'flex-end');
	const cellOf = ({ label, parts }: StyleRow) => design.cell(label, parts[0]!.properties);
	const across = $derived(cellOf(align));
	const along = $derived(cellOf(justify));
	const acrossValue = $derived(plain(across.seen, 'stretch'));
	const alongValue = $derived(plain(along.seen, isGrid ? 'stretch' : 'flex-start'));
	const direction = $derived(isGrid ? 'row' : design.cell('', ['flex-direction']).seen || 'row');
	const isColumn = $derived(direction.startsWith('column'));
	const isTurned = $derived(direction.endsWith('reverse'));
	const isWrapTurned = $derived(!isGrid && design.cell('', ['flex-wrap']).seen === 'wrap-reverse');

	/** Both values for a place on the screen, whatever the direction is. */
	function valuesAt(x: number, y: number) {
		const [main, cross] = isColumn ? [y, x] : [x, y];
		return {
			along: places[isTurned ? 2 - main : main]!,
			across: places[isWrapTurned ? 2 - cross : cross]!,
		};
	}
	const isThere = (value: string, place: string) => value === place || !places.includes(value);
	const nameOf = (x: number, y: number) =>
		x === 1 && y === 1
			? 'Center'
			: `${['Top', 'Middle', 'Bottom'][y]} ${['left', 'center', 'right'][x]}`;
</script>

<div class="flex gap-3" data-style="layout-places">
	<div>
		<p class="mb-1 flex h-5 items-center text-xs text-muted-foreground" aria-hidden="true">Place</p>
		<div
			role="group"
			aria-label="Place of the elements"
			class="grid size-23 grid-cols-3 border bg-secondary p-1"
		>
			{#each [0, 1, 2] as y (y)}
				{#each [0, 1, 2] as x (x)}
					{const at = $derived(valuesAt(x, y))}
					{const isSeen = $derived(
						isThere(alongValue, at.along) && isThere(acrossValue, at.across),
					)}
					<button
						type="button"
						aria-label={nameOf(x, y)}
						title={nameOf(x, y)}
						aria-pressed={alongValue === at.along && acrossValue === at.across}
						disabled={design.readonly}
						class="group flex cursor-pointer items-center justify-center disabled:cursor-default"
						onclick={() =>
							design.set({
								[along.properties[0]!]: at.along,
								[across.properties[0]!]: at.across,
							})}
					>
						<span
							class={[
								isSeen
									? ['size-3', across.isOwn || along.isOwn ? 'bg-brand-secondary' : 'bg-foreground']
									: 'size-1 bg-muted-foreground group-not-disabled:group-hover:size-2',
							]}
						></span>
					</button>
				{/each}
			{/each}
		</div>
	</div>
	<div class="flex min-w-0 flex-1 flex-col gap-2">
		{#each [{ row: align, cell: across, value: acrossValue }, { row: justify, cell: along, value: alongValue }] as { row, cell, value } (row.id)}
			<div data-style={row.id}>
				<div class="mb-1 flex h-5 items-center justify-between gap-1">
					<StyleLabel
						{design}
						label={row.label}
						properties={cell.properties}
						isOwn={cell.isOwn}
						seen={cell.seen}
						isAbove
					/>
				</div>
				<div class="flex">
					<StyleToggles
						label={row.label}
						property={cell.properties[0]!}
						options={row.options!}
						{value}
						isOwn={cell.isOwn}
						readonly={design.readonly}
						{isColumn}
						onset={(next) => design.put(cell.properties, next)}
					/>
				</div>
			</div>
		{/each}
	</div>
</div>
