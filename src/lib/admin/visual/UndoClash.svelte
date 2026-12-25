<script lang="ts">
	import type { SharedForm } from './shared-form.svelte.ts';
	import { firstNameOf } from './presence.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';

	/** The edit cannot be undone silently: someone has changed the same after it. */
	let { form }: { form: SharedForm } = $props();
	const clash = $derived(form.clash);
	/** The whole values, and a way to put the old one back. */
	let isReviewing = $state(false);
	const close = () => {
		form.clash = undefined;
		isReviewing = false;
	};
</script>

<Dialog
	bind:open={() => clash !== undefined, (open) => !open && close()}
	title="Undo {clash?.label ?? ''}"
	class="max-w-100"
>
	{#if clash}
		<div class="flex flex-col gap-4">
			<Alert variant="warning">
				{clash.name ? firstNameOf(clash.name) : 'Someone'} updated this after your change.
			</Alert>
			<dl class="flex flex-col gap-3">
				{#each [['Before', clash.before], ['Your edit', clash.mine], ['Current', clash.current]] as const as [name, value] (name)}
					<div class={isReviewing ? undefined : 'flex items-baseline justify-between gap-4'}>
						<dt class="shrink-0 text-muted-foreground">{name}</dt>
						<dd
							class={[
								'font-medium',
								isReviewing
									? 'mt-1 max-h-40 overflow-y-auto wrap-anywhere whitespace-pre-wrap'
									: 'min-w-0 truncate',
							]}
						>
							{value}
						</dd>
					</div>
				{/each}
			</dl>
		</div>
	{/if}
	{#snippet footer()}
		{#if isReviewing}
			<Button
				variant="outline"
				onclick={() => {
					const restore = clash?.restore;
					close();
					restore?.();
				}}
			>
				Restore the value before
			</Button>
		{:else}
			<Button variant="outline" onclick={() => (isReviewing = true)}>Review diff</Button>
		{/if}
		<Button data-autofocus onclick={close}>Keep current</Button>
	{/snippet}
</Dialog>
