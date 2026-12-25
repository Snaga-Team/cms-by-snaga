<script lang="ts" generics="T extends TreeRow & { title: string }">
	import type { TreeDrag } from './tree-drag.svelte.ts';
	import type { TreeRow } from './tree-drag.ts';

	/** The line where the moving row would go. It belongs in a cell of a row with `relative`. */
	let { drag, key }: { drag: TreeDrag<T>; key: string } = $props();
	const { mark } = $derived(drag);
</script>

{#if mark && (mark.before === key || mark.after === key)}
	<!-- From the title of this level to the end of the row. -->
	<span
		class={[
			'pointer-events-none absolute right-0 z-2 h-0.5 bg-primary',
			mark.before === key ? '-top-px' : '-bottom-px',
		]}
		style:left="calc({mark.depth} * var(--level) + 3.75rem)"
		aria-hidden="true"
	>
		<span class="absolute top-1/2 right-full size-1.5 -translate-y-1/2 bg-primary"></span>
	</span>
{/if}
