<script lang="ts">
	import { changesOf } from '../../merge.ts';
	import type { SharedForm } from './shared-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';

	/** Shows what everyone would lose before the shared copy goes back to a stored version. */
	let { form }: { form: SharedForm } = $props();

	let open = $state(false);
	let to = $state<'draft' | 'live'>('draft');
	let working = $state(false);
	export function ask(version: 'draft' | 'live') {
		to = version;
		open = true;
	}
	const name = $derived(to === 'draft' ? 'saved draft' : 'published version');
	const target = $derived(to === 'draft' ? form.base : (form.stored.live ?? {}));
	const fields = $derived(
		Object.keys(changesOf(form.values, target)).filter((handle) =>
			form.fields.some((field) => field.handle === handle && !form.isLocked(field)),
		),
	);
</script>

<Dialog
	bind:open
	title="Restore the {name}?"
	class="max-w-140"
	description="It replaces the edits of everyone who works on this {form.locale.toUpperCase()} version. This cannot be undone."
>
	{#if fields.length === 0}
		<p>Nothing differs from the {name}.</p>
	{:else}
		<ul class="flex flex-col gap-4">
			{#each fields as handle (handle)}
				<li class="border-b pb-4">
					<p class="font-medium">{form.labelOf(handle)}</p>
					<dl class="mt-2 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-2">
						{#each [['Now', form.values], ['Restored', target]] as const as [when, values] (when)}
							<dt class="text-muted-foreground">{when}</dt>
							<dd class="max-h-30 overflow-y-auto wrap-anywhere whitespace-pre-wrap">
								{form.show(handle, values)}
							</dd>
						{/each}
					</dl>
				</li>
			{/each}
		</ul>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button
			variant="destructive"
			disabled={fields.length === 0 || working}
			onclick={async () => {
				working = true;
				const isDone = await form.restore(to);
				working = false;
				if (isDone) open = false;
			}}
		>
			Restore
		</Button>
	{/snippet}
</Dialog>
