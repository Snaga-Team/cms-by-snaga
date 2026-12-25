<script lang="ts">
	import { toast } from 'svelte-sonner';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';

	/** The CSS that an element has of its own, to read and to copy. */
	interface Props {
		open: boolean;
		title: string;
		css: string;
	}
	let { open = $bindable(), title, css }: Props = $props();
</script>

<Dialog bind:open {title} class="max-w-160">
	<pre
		class="overflow-x-auto border bg-secondary p-3 font-mono text-xs whitespace-pre-wrap">{css}</pre>
	{#snippet footer()}
		<Button
			onclick={() =>
				void navigator.clipboard.writeText(css).then(
					() => toast('CSS copied', { id: 'styles' }),
					() => toast.error('The browser did not let it copy', { id: 'styles' }),
				)}
		>
			Copy
		</Button>
	{/snippet}
</Dialog>
