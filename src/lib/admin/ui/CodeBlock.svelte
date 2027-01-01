<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import { toast } from 'svelte-sonner';
	import Button from './Button.svelte';

	/** A file that people read and copy, with numbers of its lines. */
	let {
		name,
		text,
		plain = false,
	}: {
		name: string;
		text: string;
		/** For a block that stands on the page itself and not in a card. */
		plain?: boolean;
	} = $props();
	const lines = $derived(text.trimEnd().split('\n'));

	async function copy() {
		try {
			await navigator.clipboard.writeText(text);
			toast.success(`${name} copied`);
		} catch {
			toast.error('The browser did not allow copying');
		}
	}
</script>

<div class={['border', plain && 'bg-background']}>
	<div class="flex items-center justify-between border-b py-1 pr-1 pl-3">
		<span class="font-mono text-xs">{name}</span>
		<Button variant="ghost" size="icon" aria-label="Copy {name}" onclick={copy}>
			<Copy aria-hidden="true" />
		</Button>
	</div>
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		tabindex="0"
		role="region"
		aria-label={name}
		class={[
			'flex max-h-[55dvh] gap-4 overflow-auto p-3 font-mono text-xs',
			!plain && 'bg-secondary',
		]}
	>
		<pre class="text-right text-muted-foreground select-none" aria-hidden="true">{lines
				.map((_, index) => index + 1)
				.join('\n')}</pre>
		<pre>{lines.join('\n')}</pre>
	</div>
</div>
