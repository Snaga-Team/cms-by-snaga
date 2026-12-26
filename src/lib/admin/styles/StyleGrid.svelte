<script lang="ts">
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import Settings2 from '@lucide/svelte/icons/settings-2';
	import type { Design } from './design.svelte.ts';
	import {
		MOST_TRACKS,
		readTracks,
		shareOf,
		withCount,
		writeTracks,
		type Tracks,
	} from './grid-tracks.ts';
	import Button from '../ui/Button.svelte';
	import GridSizes from './GridSizes.svelte';
	import StyleLabel from './StyleLabel.svelte';

	/** How many columns and rows a grid has, with a picture of it that opens their sizes. */
	let { design }: { design: Design } = $props();

	const axes = $derived(
		[
			{ label: 'Columns', noun: 'column', property: 'grid-template-columns', size: '1fr' },
			{ label: 'Rows', noun: 'row', property: 'grid-template-rows', size: 'auto' },
		].map((axis) => {
			const cell = design.cell(axis.label, [axis.property]);
			const tracks = readTracks(cell.css);
			const count = tracks.kind === 'list' ? tracks.sizes.length : 0;
			const isColumns = axis.noun === 'column';
			return {
				...axis,
				cell,
				tracks,
				// A grid without columns has one all the same.
				count: isColumns && tracks.kind === 'list' ? Math.max(count, 1) : count,
				least: isColumns ? 1 : 0,
				isAuto: isColumns ? tracks.kind === 'fit' : tracks.kind === 'list' && count === 0,
				put: (next: Exclude<Tracks, { kind: 'custom' }>) =>
					design.put([axis.property], writeTracks(next)),
			};
		}),
	);
	type Axis = (typeof axes)[number];
	const setCount = ({ tracks, size, put, least }: Axis, count: number) =>
		put({
			kind: 'list',
			sizes: withCount(
				tracks.kind === 'list' ? tracks.sizes : [],
				Math.min(Math.max(count, least), MOST_TRACKS),
				size,
			),
		});
	const toggleAuto = ({ noun, isAuto, size, put }: Axis) =>
		noun === 'row'
			? put({ kind: 'list', sizes: isAuto ? [size] : [] })
			: put(isAuto ? { kind: 'list', sizes: [size] } : { kind: 'fit', min: '240px' });
	const shown = ({ tracks, count, isAuto }: Axis) =>
		tracks.kind === 'custom' ? 'Custom' : isAuto ? 'Auto' : String(count);
	const picture = ({ tracks, noun }: Axis) => {
		const sizes = tracks.kind === 'list' ? tracks.sizes : [];
		return (
			sizes.length > 0
				? sizes
				: Array<string>(noun === 'row' ? 2 : tracks.kind === 'list' ? 1 : 3).fill('1fr')
		)
			.map((size) => `minmax(0, ${shareOf(size)}fr)`)
			.join(' ');
	};
	const cellsIn = (template: string) => template.split(') ').length;
	const [columns, rows] = $derived(axes.map(picture));
	let editing = $state(false);
</script>

<div class="grid grid-cols-2 gap-2">
	{#each axes as axis (axis.label)}
		{const { label, noun, cell, tracks, count, least, isAuto } = $derived(axis)}
		<div class="min-w-0" data-style="layout-{label.toLowerCase()}">
			<div class="mb-1 flex h-5 items-center gap-1">
				<StyleLabel
					{design}
					{label}
					properties={cell.properties}
					isOwn={cell.isOwn}
					seen={cell.seen}
					isAbove
				/>
				<button
					type="button"
					aria-label="{label}: auto"
					aria-pressed={isAuto}
					title={noun === 'column'
						? 'As many columns as fit the width'
						: 'The content makes the rows'}
					disabled={design.readonly}
					class="ml-auto h-5 cursor-pointer border border-transparent bg-secondary px-1.5 text-xs text-muted-foreground not-disabled:hover:text-foreground disabled:cursor-default aria-pressed:border-border aria-pressed:bg-background aria-pressed:text-foreground"
					onclick={() => toggleAuto(axis)}
				>
					Auto
				</button>
			</div>
			<div
				class={[
					'flex h-8 items-center border bg-background',
					cell.isOwn ? 'border-brand-secondary' : 'border-input',
				]}
			>
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label="Fewer {noun}s"
					disabled={design.readonly || tracks.kind !== 'list' || count <= least}
					onclick={() => setCount(axis, count - 1)}
				>
					<Minus aria-hidden="true" />
				</Button>
				<input
					type="text"
					inputmode="numeric"
					autocomplete="off"
					aria-label={label}
					value={shown(axis)}
					readonly={design.readonly}
					class="h-full min-w-0 flex-1 bg-transparent text-center outline-offset-0 read-only:cursor-default"
					onfocus={(event) => event.currentTarget.select()}
					onkeydown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
					onchange={(event) => {
						const typed = event.currentTarget.value.trim();
						if (/^\d+$/.test(typed)) setCount(axis, Number(typed));
						else if (/^auto$/i.test(typed) && !isAuto) toggleAuto(axis);
						event.currentTarget.value = shown(axis);
					}}
				/>
				<Button
					variant="ghost"
					size="icon-sm"
					aria-label="More {noun}s"
					disabled={design.readonly || count >= MOST_TRACKS || tracks.kind === 'custom'}
					onclick={() => setCount(axis, count + 1)}
				>
					<Plus aria-hidden="true" />
				</Button>
			</div>
		</div>
	{/each}
	<button
		type="button"
		class="group relative col-span-2 h-20 cursor-pointer border bg-secondary p-1.5 hover:border-ring"
		aria-label="Sizes of columns and rows"
		title="Sizes of columns and rows"
		onclick={() => (editing = true)}
	>
		<span
			class="grid size-full gap-1"
			style:grid-template-columns={columns}
			style:grid-template-rows={rows}
		>
			{#each { length: cellsIn(columns!) * cellsIn(rows!) } as _, index (index)}
				<span class="border border-dashed border-muted-foreground/50 bg-background"></span>
			{/each}
		</span>
		<span
			class="absolute right-2.5 bottom-2.5 flex size-6 items-center justify-center border bg-background"
		>
			<Settings2 class="size-3.5" aria-hidden="true" />
		</span>
	</button>
</div>
{#if editing}<GridSizes {design} {axes} onclose={() => (editing = false)} />{/if}
