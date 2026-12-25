<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { EditorLease } from './lease.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';

	/** Who edits it now, and how the others get their turn. */
	interface Props {
		lease: EditorLease;
		/** What the person edits, with the way to save it. */
		form: { dirty: boolean; saving: boolean; save: () => Promise<boolean> };
		/** Such as `template`. */
		thing: string;
		/** `thing` is a plural, such as `SEO settings`. */
		isMany?: boolean;
		/** What the person can still do. */
		note?: string;
	}
	let { lease, form, thing, isMany = false, note }: Props = $props();
	const { editor, isMine, isWaiting, requests, mayTake } = $derived(lease.view);
	let taking = $state(false);

	async function act(...what: Parameters<EditorLease['act']>) {
		if (await lease.act(...what)) return;
		toast.error('Nothing changed', { description: 'Check your connection and try again.' });
	}
	/** The next editor starts with everything that this one has done. */
	async function handOver(to: string) {
		if (form.dirty && !(await form.save())) return;
		await act('give', to);
	}
</script>

{#if isMine && requests[0]}
	{const [first, ...others] = $derived(requests)}
	<div class="mb-6">
		<Alert variant="warning" title="{first!.name} asks to edit">
			<p>
				Your changes are saved before you hand it over.
				{#if others.length > 0}Also waiting: {others.map(({ name }) => name).join(', ')}.{/if}
			</p>
			<div class="mt-2 flex flex-wrap gap-2">
				<Button size="sm" disabled={lease.busy || form.saving} onclick={() => handOver(first!.id)}>
					Hand over
				</Button>
				<Button variant="outline" size="sm" disabled={lease.busy} onclick={() => act('keep')}>
					Keep editing
				</Button>
			</div>
		</Alert>
	</div>
{:else if !isMine && editor}
	<div class="mb-6">
		<Alert variant="info" title="{editor.name} is editing {isMany ? 'the' : 'this'} {thing}">
			<p>
				{isWaiting
					? 'You have asked for access. It opens here as soon as it is free.'
					: 'You see the last saved version.'}
			</p>
			{#if note}<p class="mt-1">{note}</p>{/if}
			{#if form.dirty}
				<p class="mt-1">Your own unsaved changes stay in this browser until you can edit again.</p>
			{/if}
			<div class="mt-2 flex flex-wrap gap-2">
				{#if !isWaiting}
					<Button size="sm" disabled={lease.busy} onclick={() => act('request')}>
						Request access
					</Button>
				{/if}
				{#if mayTake}
					<Button variant="outline" size="sm" disabled={lease.busy} onclick={() => (taking = true)}>
						Take over
					</Button>
				{/if}
			</div>
		</Alert>
	</div>
	<AlertDialog
		bind:open={taking}
		title="Take over from {editor.name}?"
		description="They can no longer save. What they have not saved stays in their browser, and they can ask for access again."
		confirm="Take over"
		onconfirm={() => void act('take')}
	/>
{/if}
