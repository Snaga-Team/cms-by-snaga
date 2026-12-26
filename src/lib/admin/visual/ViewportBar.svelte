<script lang="ts">
	import Monitor from '@lucide/svelte/icons/monitor';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import TabletSmartphone from '@lucide/svelte/icons/tablet-smartphone';
	import type { CanvasView } from './canvas-view.svelte.ts';
	import { showZoom } from './canvas.ts';
	import { breakpoints } from '../../styles.ts';
	import type { SharedStyles } from '../styles/shared-styles.svelte.ts';
	import Button from '../ui/Button.svelte';
	import SiteTheme from '../styles/SiteTheme.svelte';
	import ViewportMenu from './ViewportMenu.svelte';

	/** Width, zoom and theme of the site in Visual. */
	let { view, shared }: { view: CanvasView; shared: SharedStyles } = $props();
	const icons = { desktop: Monitor, tablet: TabletSmartphone, mobile: Smartphone };
	const zoom = $derived(showZoom(view.scale, 0));
</script>

<div class="flex items-center gap-0.5">
	<div role="group" aria-label="Breakpoint" class="flex gap-0.5">
		{#each breakpoints.toReversed() as { handle, label, width } (handle)}
			{const Icon = $derived(icons[handle])}
			<Button
				variant="ghost"
				size="icon"
				aria-label={label}
				title="{label} · {width} px"
				aria-pressed={view.breakpoint.handle === handle}
				class="aria-pressed:bg-muted"
				onclick={() => view.resize(width)}
			>
				<Icon aria-hidden="true" />
			</Button>
		{/each}
	</div>
	<ViewportMenu {view} label="Width of the site: {view.width} px" text="{view.width} px" />
	<!-- The same menu as the width, so a narrow header does without it. -->
	<div class="max-xl:hidden">
		<ViewportMenu {view} label="Zoom: {zoom}" text={view.isFit ? `Fit · ${zoom}` : zoom} />
	</div>
	<SiteTheme {view} {shared} />
</div>
