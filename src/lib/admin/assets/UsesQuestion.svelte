<!-- A question over the step before it. -->
<script lang="ts">
	import type Trash2 from '@lucide/svelte/icons/trash';

	let { icon: Icon, color, text }: { icon: typeof Trash2; color: string; text: string } = $props();
</script>

<div class="flex gap-4">
	<div class={['flex size-16 shrink-0 items-center justify-center', color]}>
		<Icon class="size-8" aria-hidden="true" />
	</div>
	<p class="text-muted-foreground">{text}</p>
</div>
