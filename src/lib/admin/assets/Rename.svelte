<script lang="ts">
	import type { ApiResult } from '../api.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		open: boolean;
		/** Such as `folder`. */
		thing: string;
		name: string;
		/** Stays at the end of the name, such as `.jpg`. */
		suffix?: string;
		send: (name: string) => Promise<ApiResult<unknown>>;
	}
	let { open = $bindable(), thing, name, suffix, send }: Props = $props();

	// The dialog is made anew each time it opens.
	let next = $state(initially(() => name));
	let busy = $state(false);
	let error = $state('');
	let message = $state('');

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		const result = await send(next);
		busy = false;
		if (result.ok) {
			open = false;
			return;
		}
		error = result.errors[0]?.message ?? '';
		message = error ? '' : result.message;
		if (error) document.getElementById('rename-name')?.focus();
	}
</script>

<Dialog bind:open title="Rename {thing}" description="Everything that uses it keeps working.">
	<form id="rename" class="flex flex-col gap-6" onsubmit={save} novalidate>
		{#if message}<Alert>{message}</Alert>{/if}
		<Field id="rename-name" label="Name" {error}>
			{#snippet children(control)}
				<div class="flex items-center gap-2">
					<Input
						{...control}
						bind:value={next}
						class="min-w-0 flex-1"
						data-autofocus
						required
						autocomplete="off"
					/>
					{#if suffix}<span class="text-muted-foreground">{suffix}</span>{/if}
				</div>
			{/snippet}
		</Field>
	</form>
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button type="submit" form="rename" disabled={busy}>Rename</Button>
	{/snippet}
</Dialog>
