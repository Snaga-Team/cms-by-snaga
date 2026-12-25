<script lang="ts" generics="T extends TreeRow & { title: string }">
	import type { Snippet } from 'svelte';
	import { LEVEL, type TreeDrag } from './tree-drag.svelte.ts';
	import type { TreeRow } from './tree-drag.ts';

	/** Around a table whose rows can be moved. */
	let { drag, children }: { drag: TreeDrag<T>; children: Snippet } = $props();
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
	style:--level="{LEVEL}px"
	ondragover={drag.ondragover}
	ondrop={(event) => {
		event.preventDefault();
		drag.drop();
	}}
>
	{@render children()}
</div>
<p id="move-help" class="sr-only">Press Enter, then use the arrow keys.</p>
<p class="sr-only" aria-live="assertive">{drag.spoken}</p>
