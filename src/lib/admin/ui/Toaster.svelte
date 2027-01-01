<script lang="ts">
	import { Toaster } from 'svelte-sonner';
</script>

<!-- Unstyled: the default look has rounded corners and a shadow. -->
<Toaster
	position="bottom-right"
	toastOptions={{
		unstyled: true,
		classes: {
			toast:
				'flex w-(--width) items-center gap-3 border bg-popover p-4 font-sans text-popover-foreground',
			warning:
				'bg-warning-subtle! text-warning-subtle-foreground! [&_[data-description]]:text-inherit!',
			content: 'min-w-0 flex-1',
			title: 'text-sm font-medium',
			description: 'text-xs text-muted-foreground',
			actionButton:
				'h-7 shrink-0 cursor-pointer bg-primary px-2.5 text-xs font-medium text-primary-foreground hover:bg-primary-hover',
		},
	}}
/>

<style>
	/* A page of full height has its main button at the bottom: a message stands above it. */
	:global(:root:has([data-full-height]) [data-sonner-toaster]) {
		--offset-bottom: calc(var(--spacing) * 22) !important;
		--mobile-offset-bottom: calc(var(--spacing) * 22) !important;
	}
</style>
