<script lang="ts">
	let { class: className }: { class?: string } = $props();
</script>

<div
	aria-hidden="true"
	class={['h-4 animate-pulse bg-muted motion-reduce:animate-none', className]}
></div>
