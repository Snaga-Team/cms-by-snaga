<script lang="ts">
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import type { StyleUsage } from '../../server/styles/style-impact.ts';
	import { PAGE_BODY } from '../../composition.ts';
	import { api } from '../api.ts';
	import { count } from '../format.ts';
	import type { SharedStyles, StyleEdit } from './shared-styles.svelte.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import DropdownMenu from '../ui/DropdownMenu.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import LeaseAlerts from '../templates/LeaseAlerts.svelte';
	import ReviewStyle from './ReviewStyle.svelte';
	import StyleUses from './StyleUses.svelte';
	import MenuItem from '../ui/MenuItem.svelte';

	/** Says that the panel changes a shared style now, how far it reaches, and how to finish. */
	interface Props {
		shared: SharedStyles;
		edit: StyleEdit;
		title: string;
	}
	let { shared, edit, title }: Props = $props();

	const isClass = $derived(edit.kind === 'classes');
	const stored = $derived(
		isClass
			? shared.library?.classes.find(({ handle }) => handle === edit.handle)
			: shared.library?.bases[edit.handle],
	);
	const hasDraft = $derived(stored?.seen.draft !== undefined);
	const mayDiscard = $derived(hasDraft && (!isClass || stored?.seen.live !== undefined));

	let usage = $state.raw<StyleUsage>();
	$effect(() => {
		// A save can come with other elements in it.
		void shared.library;
		void api('GET', `styles/${edit.kind}/${edit.handle}/usage`).then((result) => {
			if (result.ok) usage = result.data;
		});
	});
	const pages = $derived(usage ? usage.pages.length + usage.hidden : 0);
	const isUsed = $derived(!!usage && (usage.elements > 0 || pages > 0));
	let viewing = $state(false);
	let reviewing = $state(false);
	let discarding = $state(false);
	let deleting = $state(false);
</script>

<div class="flex flex-col gap-3">
	<div class="-mb-6 empty:hidden">
		<LeaseAlerts
			lease={edit.lease}
			form={edit}
			thing={isClass ? 'class' : 'component base'}
			note="You can still change this element alone."
		/>
	</div>
	{#if edit.isBehind}
		<Alert variant="warning" title="Someone has saved another version">
			<div class="mt-2 flex flex-wrap gap-2">
				<Button size="sm" onclick={() => edit.settle('theirs')}>Use theirs</Button>
				<Button size="sm" variant="outline" onclick={() => edit.settle('mine')}>Keep mine</Button>
			</div>
		</Alert>
	{/if}
	{#if edit.handle === PAGE_BODY && !isClass}
		<Alert variant="warning">Every page of the site has it, also those without a template.</Alert>
	{:else if usage}
		<Alert variant={isUsed ? 'warning' : 'info'}>
			{#if isUsed}
				{count(usage.elements, 'element')} on {count(pages, 'page')}
				{usage.elements === 1 ? 'uses' : 'use'}
				{isClass ? 'this class' : 'this base'}.
				<button
					type="button"
					class="cursor-pointer underline underline-offset-4"
					onclick={() => (viewing = true)}
				>
					View usage
				</button>
			{:else}
				Nothing that is saved uses it yet.
			{/if}
		</Alert>
	{/if}
	{#each edit.errors as { message } (message)}<Alert>{message}</Alert>{/each}
	{#if isClass && edit.mayEdit}
		<Field id="style-title" label="Class name">
			{#snippet children(control)}
				<Input
					{...control}
					maxlength={100}
					autocomplete="off"
					bind:value={
						() => String(edit.data.title ?? ''),
						(title) => edit.change({ ...edit.data, title: String(title) })
					}
				/>
			{/snippet}
		</Field>
	{/if}
	{#if edit.mayEdit}
		<div class="flex items-center gap-2">
			<Button
				disabled={edit.isBehind || edit.saving || !(edit.dirty || hasDraft)}
				onclick={() => (reviewing = true)}
			>
				Review changes
			</Button>
			<Button variant="outline" disabled={!edit.dirty} onclick={() => edit.revert()}>Revert</Button>
			<DropdownMenu class="w-56">
				{#snippet trigger(props)}
					<Button {...props} variant="ghost" size="icon" aria-label="Actions for {title}">
						<Ellipsis aria-hidden="true" />
					</Button>
				{/snippet}
				<MenuItem disabled={!mayDiscard} onSelect={() => (discarding = true)}>
					Discard draft
				</MenuItem>
				{#if isClass}
					<MenuItem danger disabled={!usage || isUsed} onSelect={() => (deleting = true)}>
						Delete class
					</MenuItem>
				{/if}
			</DropdownMenu>
		</div>
	{/if}
</div>

{#if viewing && usage}
	<Dialog bind:open={viewing} title="Usage of {title}" class="max-w-140">
		<div class="flex flex-col gap-4"><StyleUses {usage} /></div>
		{#snippet footer()}<Button variant="outline" onclick={() => (viewing = false)}>Close</Button>
		{/snippet}
	</Dialog>
{/if}
{#if reviewing}<ReviewStyle {edit} onclose={() => (reviewing = false)} />{/if}
<AlertDialog
	bind:open={discarding}
	destructive
	title="Discard the draft of {title}?"
	description="It goes back to what the site shows. The draft cannot be restored."
	confirm="Discard draft"
	onconfirm={() => void edit.remove('draft')}
/>
<AlertDialog
	bind:open={deleting}
	destructive
	title="Delete {title}?"
	description="No element has it. After this only Git can bring it back."
	confirm="Delete class"
	onconfirm={() => void edit.remove('all').then((isDone) => isDone && shared.leaveScope())}
/>
