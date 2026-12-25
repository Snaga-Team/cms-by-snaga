<script lang="ts">
	import type { ComponentProps } from 'svelte';
	import type { CanvasView } from './canvas-view.svelte.ts';
	import { clamp, INSPECTOR } from './canvas.ts';
	import DragEdge from '../ui/DragEdge.svelte';
	import Inspector from './Inspector.svelte';

	/** The inspector on the right of the canvas, as wide as the person made it. */
	interface Props extends ComponentProps<typeof Inspector> {
		view: CanvasView;
		inert?: boolean;
	}
	let { view, inert, ...rest }: Props = $props();
</script>

<aside
	class="relative shrink-0 border-l"
	style:width="{view.inspector}px"
	aria-label="Inspector"
	{inert}
>
	<DragEdge
		label="Width of the inspector"
		value={view.inspector}
		range={INSPECTOR}
		ratio={-1}
		onvalue={(width) => view.set({ inspector: Math.round(clamp(width, INSPECTOR)) })}
		class="absolute inset-y-0 -left-1 z-1"
	/>
	<Inspector {view} {...rest} />
</aside>
