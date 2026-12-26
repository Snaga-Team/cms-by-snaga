<script lang="ts" generics="T extends TreeRow & { title: string }">
	import GripVertical from '@lucide/svelte/icons/grip-vertical';
	import type { TreeDrag } from './tree-drag.svelte.ts';
	import type { TreeRow } from './tree-drag.ts';

	let { drag, row }: { drag: TreeDrag<T>; row: T } = $props();
</script>

<!-- Not a button: Firefox does not drag buttons. -->
<span
	id="move-{row.key}"
	role="button"
	tabindex="0"
	draggable="true"
	aria-label="Move {row.title}"
	aria-pressed={drag.isHeld(row.key)}
	aria-describedby="move-help"
	title="Drag to move, or press Enter and use the arrow keys"
	class="flex size-8 cursor-grab items-center justify-center text-muted-foreground opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground"
	ondragstart={(event) => drag.ondragstart(event, row)}
	ondragend={drag.cancel}
	onkeydown={(event) => drag.onkeydown(event, row)}
	onblur={drag.onblur}
>
	<GripVertical class="size-4" aria-hidden="true" />
</span>
