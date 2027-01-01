<script lang="ts">
	import Anchor from '@lucide/svelte/icons/anchor';
	import type { AnchorPlace } from '../../preview/messages.ts';

	/** Where the anchors of the page are. Only here: the page itself has nothing to see of them. */
	interface Props {
		/** From the top. */
		anchors: AnchorPlace[];
		scale?: number;
		onselect: (path: string) => void;
	}
	let { anchors, scale = 1, onselect }: Props = $props();

	/** Height of a name with the space after it. */
	const TAG = 24;
	/** Anchors whose names would cover each other stand in one row. */
	const rows = $derived.by(() => {
		const found: AnchorPlace[][] = [];
		for (const anchor of anchors) {
			const row = found.at(-1);
			if (row && (anchor.y - row[0]!.y) * scale < TAG) row.push(anchor);
			else found.push([anchor]);
		}
		return found;
	});
</script>

{#each rows as row (row[0]!.path)}
	{#each row as { path, y } (path)}
		<!-- At the very end of the page it would be out of sight. -->
		<div
			data-anchor
			class="absolute inset-x-0 h-0.5 bg-brand-secondary"
			style={`top: min(${y * scale}px, 100% - 2px)`}
		></div>
	{/each}
	<!-- On the right, because the name of the chosen element is on the left. -->
	<div
		class={['absolute right-0 flex gap-0.5', row[0]!.y * scale >= TAG && '-translate-y-full']}
		style={`top: ${row[0]!.y * scale}px`}
	>
		{#each row as { path, id } (path)}
			<!-- From the keyboard it is in Layers. -->
			<button
				type="button"
				tabindex="-1"
				title="Choose the anchor"
				class="pointer-events-auto flex h-5.5 cursor-pointer items-center gap-1 bg-brand-secondary px-1.5 text-xs font-semibold whitespace-nowrap text-brand-secondary-foreground hover:bg-brand-secondary-hover"
				onclick={() => onselect(path)}
			>
				<Anchor class="size-3.5" />
				Anchor
				{#if id}<span class="max-w-40 truncate font-mono font-normal">#{id}</span>{/if}
			</button>
		{/each}
	</div>
{/each}
