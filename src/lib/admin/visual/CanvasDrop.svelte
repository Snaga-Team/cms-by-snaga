<script lang="ts">
	import { lineOf, type PageDrag } from './canvas-drag.svelte.ts';
	import { scaled } from './canvas.ts';
	import type { Structure } from './structure.svelte.ts';

	/** Takes what is dragged over the page, and shows where it would go. */
	interface Props {
		structure: Structure;
		drag: PageDrag;
		scale: number;
	}
	let { structure, drag, scale }: Props = $props();
</script>

<!-- The site would take the thing for its own. -->
<div
	class="absolute inset-0 z-10 overflow-hidden"
	role="presentation"
	ondragover={drag.ondragover}
	ondragleave={drag.leave}
	ondrop={drag.drop}
>
	{#if drag.level && structure.drag?.over}
		{const { side } = $derived(structure.drag.over)}
		<div
			data-drop={side}
			class={side === 'inside'
				? 'absolute outline-2 -outline-offset-2 outline-primary outline-dashed'
				: 'absolute min-h-0.5 min-w-0.5 bg-primary'}
			style={scaled(
				side === 'inside' ? drag.level.box : lineOf(drag.level, side === 'after'),
				scale,
			)}
		></div>
	{:else if structure.drag?.refused}
		<p
			class="absolute inset-x-4 bottom-4 bg-warning-subtle p-2.5 text-center text-warning-subtle-foreground"
			aria-hidden="true"
		>
			{structure.drag.refused}.
		</p>
	{/if}
</div>
