<script lang="ts">
	import Button from './Button.svelte';
	import Field from './Field.svelte';
	import Input from './Input.svelte';

	/** A value that is shown once, such as a secret link. */
	let { id, label, value }: { id: string; label: string; value: string } = $props();
	let copied = $state(false);

	async function copy() {
		const input = document.getElementById(id) as HTMLInputElement;
		input.select();
		try {
			await navigator.clipboard.writeText(input.value);
		} catch {
			// The clipboard needs HTTPS. The older command also works without it.
			if (!document.execCommand('copy')) return;
		}
		copied = true;
	}
</script>

<div>
	<Field {id} {label}>
		{#snippet children(control)}
			<div class="flex gap-2">
				<Input
					{...control}
					{value}
					readonly
					class="font-mono text-xs"
					onfocus={(event) => event.currentTarget.select()}
				/>
				<!-- The step changes under the focus: it must not fall back to the page. -->
				<Button {@attach (node: HTMLElement) => node.focus()} data-autofocus onclick={copy}>
					{copied ? 'Copied' : 'Copy link'}
				</Button>
			</div>
		{/snippet}
	</Field>
	<p class="sr-only" role="status">{copied ? 'Link copied' : ''}</p>
</div>
