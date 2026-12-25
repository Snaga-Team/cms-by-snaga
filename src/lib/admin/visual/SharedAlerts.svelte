<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { showValue } from '../../merge.ts';
	import { isEmpty } from '../../is-empty.ts';
	import { formatMoment } from '../format.ts';
	import type { SharedForm } from './shared-form.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import ResolveConflict from '../content/ResolveConflict.svelte';

	/** What the person has to know about the shared copy, above the fields. */
	let { form, thing }: { form: SharedForm; thing: string } = $props();
	const { local, link } = $derived(form);
	const mine = $derived(
		Object.keys(local?.mine ?? {}).map((handle) => ({ handle, label: form.labelOf(handle) })),
	);
	let comparing = $state(false);
</script>

<div class="flex flex-col gap-3 has-[>*]:mb-6">
	{#if form.gone}
		<Alert title="This {thing} is no longer available">
			It was deleted, or your access to it has changed. Copy your text before you leave.
		</Alert>
	{:else if link === 'offline'}
		<Alert variant="warning" title="No connection to Snaga">
			{form.ready
				? 'Your changes are stored locally. You can continue editing text.'
				: 'Editing starts when the connection is back.'}
		</Alert>
	{:else if link === 'retrying' && form.ready}
		<Alert variant="info" title="Reconnecting to Snaga">
			Your local edits will be compared with the shared copy.
		</Alert>
	{/if}
	{#if form.displaced}
		{const { name, removed, element, field, value } = $derived(form.displaced)}
		{const text = $derived(isEmpty(value) ? '' : showValue(value, form.names))}
		<Alert
			variant="info"
			title="{name} deleted {removed} while you were editing {removed === element
				? 'it'
				: `its ${element}`}."
		>
			{#if text}
				<label class="mt-2 block">
					{field}
					<textarea readonly rows="3" class="control mt-1 w-full p-1.5 text-foreground"
						>{text}</textarea
					>
				</label>
				<p class="mt-1">Your text is only here. Copy it if you need it elsewhere.</p>
			{/if}
			<div class="mt-2 flex flex-wrap gap-2">
				{#if text}
					<Button
						size="sm"
						onclick={async () => {
							try {
								await navigator.clipboard.writeText(text);
								toast('Text copied');
							} catch {
								toast.error('The browser did not copy the text', {
									description: 'Select it and copy it yourself.',
								});
							}
						}}
					>
						Copy text
					</Button>
				{/if}
				<Button
					size="sm"
					variant="outline"
					class="text-foreground"
					onclick={() => (form.displaced = undefined)}
				>
					Dismiss
				</Button>
			</div>
		</Alert>
	{/if}
	{#if local && !form.gone}
		<Alert
			variant="warning"
			title={local.found
				? 'A local copy was found after your last session ended.'
				: `Someone else changed ${mine.map(({ label }) => label).join(', ')} first.`}
		>
			<dl class="mt-1 grid grid-cols-[auto_1fr] gap-x-4">
				<dt>Local changes</dt>
				<dd>{formatMoment(local.time)}</dd>
				<dt>Server version</dt>
				<dd>{form.changed ? formatMoment(form.changed) : 'No unsaved edits'}</dd>
			</dl>
			{#if form.mayEdit}
				<div class="mt-2 flex flex-wrap gap-2">
					<Button size="sm" onclick={() => (comparing = true)}>Review changes</Button>
					<Button
						size="sm"
						variant="outline"
						class="text-foreground"
						onclick={() => form.decide(mine.map(({ handle }) => handle))}
					>
						Discard local
					</Button>
				</div>
			{/if}
		</Alert>
	{/if}
</div>

{#if local}
	<ResolveConflict
		bind:open={comparing}
		from="shared"
		fields={mine}
		base={local.base}
		mine={local.mine}
		theirs={form.values}
		show={form.show}
		onresolve={(drop) => form.decide(drop)}
	/>
{/if}
