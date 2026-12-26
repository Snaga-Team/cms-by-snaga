<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import X from '@lucide/svelte/icons/x';
	import type { StyleProperty } from '../../style-properties.ts';
	import type { Cell, Design } from './design.svelte.ts';
	import { MOST_TRACKS, trackSizes, type Tracks } from './grid-tracks.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import StyleInput from './StyleInput.svelte';

	/** The size of every column and row. The page behind it follows at once. */
	interface Props {
		design: Design;
		axes: {
			label: string;
			noun: string;
			property: StyleProperty;
			/** Of a new one. */
			size: string;
			cell: Cell;
			tracks: Tracks;
			put: (tracks: Exclude<Tracks, { kind: 'custom' }>) => void;
		}[];
		onclose: () => void;
	}
	let { design, axes, onclose }: Props = $props();
</script>

<Dialog
	bind:open={() => true, (open) => !open && onclose()}
	title="Grid sizes"
	description="fr is a share of the free room, % a part of the whole width."
	class="max-w-160"
>
	<div class="grid gap-6 sm:grid-cols-2">
		{#each axes as { label, noun, property, size, cell, tracks, put } (label)}
			<section aria-label={label} class="flex flex-col gap-2">
				<h3 class="font-semibold">{label}</h3>
				{#if tracks.kind === 'fit'}
					<p class="text-muted-foreground">As many as fit. None is narrower than this:</p>
					<StyleInput
						property="width"
						label="Smallest width"
						control="length"
						value={tracks.min}
						placeholder=""
						start={tracks.min}
						isOwn={cell.isOwn}
						readonly={design.readonly}
						presets={['160px', '200px', '240px', '280px', '320px', '400px']}
						onset={(min) => min && put({ kind: 'fit', min })}
					/>
				{:else if tracks.kind === 'list'}
					{const { sizes } = $derived(tracks)}
					<ol class="flex flex-col gap-2">
						{#each sizes as one, index (index)}
							<li class="flex items-start gap-2">
								<span class="w-5 shrink-0 pt-1.5 text-muted-foreground">{index + 1}</span>
								<StyleInput
									{property}
									label="Size of {noun} {index + 1}"
									control="length"
									value={one}
									placeholder={one}
									start={one}
									isOwn={cell.isOwn}
									readonly={design.readonly}
									presets={trackSizes}
									onset={(next) => put({ kind: 'list', sizes: sizes.with(index, next ?? size) })}
								/>
								{#if !design.readonly}
									<Button
										variant="ghost"
										size="icon"
										aria-label="Remove {noun} {index + 1}"
										onclick={() => put({ kind: 'list', sizes: sizes.toSpliced(index, 1) })}
									>
										<X aria-hidden="true" />
									</Button>
								{/if}
							</li>
						{:else}
							<li class="text-muted-foreground">
								{noun === 'row'
									? 'Auto: the content makes the rows.'
									: 'One column, as wide as the grid.'}
							</li>
						{/each}
					</ol>
					{#if !design.readonly}
						<Button
							variant="outline"
							class="self-start"
							disabled={sizes.length >= MOST_TRACKS}
							onclick={() => put({ kind: 'list', sizes: [...sizes, sizes.at(-1) ?? size] })}
						>
							<Plus aria-hidden="true" />
							Add {noun}
						</Button>
					{/if}
				{:else}
					<p class="text-muted-foreground">These {noun}s are written in CSS.</p>
				{/if}
				<div class="mt-2 border-t pt-3">
					<p class="mb-1 text-xs text-muted-foreground" aria-hidden="true">CSS</p>
					<StyleInput
						{property}
						label="CSS of {noun}s"
						control="text"
						value={cell.value}
						placeholder={cell.inherited}
						start=""
						isOwn={cell.isOwn}
						readonly={design.readonly}
						onset={(next) => design.put([property], next)}
					/>
				</div>
			</section>
		{/each}
	</div>
	{#snippet footer()}<Button onclick={onclose}>Done</Button>{/snippet}
</Dialog>
