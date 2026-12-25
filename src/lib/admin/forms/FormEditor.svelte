<script lang="ts">
	import { goto } from '$app/navigation';
	import type { FormView } from '../../server/forms/forms-types.ts';
	import type { Uses } from '../../server/assets/uses.ts';
	import { api } from '../api.ts';
	import { FormBuilder } from './form-builder.svelte.ts';
	import { usedOn } from './form-uses.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import LeaveGuard from '../ui/LeaveGuard.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
	import AddFormField from './AddFormField.svelte';
	import FormCanvas from './FormCanvas.svelte';
	import FormInspector from './FormInspector.svelte';
	import FormTabs from './FormTabs.svelte';
	import FormPreview from './FormPreview.svelte';
	import FormSettings, { hasControl } from './FormSettings.svelte';
	import FormUses from './FormUses.svelte';
	import MoveFormField from './MoveFormField.svelte';
	import NewForm from './NewForm.svelte';
	import ShorterRetention from './ShorterRetention.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import ActionsMenu from '../ui/ActionsMenu.svelte';
	import { initially } from '../initially.ts';

	interface Props {
		view: FormView;
		tab: 'fields' | 'settings';
		onreload: () => void;
	}
	let { view, tab, onreload }: Props = $props();
	const builder = new FormBuilder(initially(() => view));
	const { field, dirty, mayEdit } = $derived(builder);
	const saved = $derived({ handle: builder.view.handle, title: builder.view.title });

	let adding = $state(false);
	let moving = $state(false);
	let copying = $state(false);
	let previewing = $state(false);
	let discarding = $state(false);
	let gone = $state(false);
	let uses = $state<FormUses>();
	let usage = $state.raw<Uses>();
	void api(
		'GET',
		initially(() => `forms/${view.handle}/usage` as const),
	).then((result) => {
		if (result.ok) usage = result.data;
	});

	/** The mistakes that have no control on this screen. */
	const loose = $derived(
		builder.errors.filter(
			({ id, setting }) =>
				id === undefined &&
				setting !== 'title' &&
				setting !== 'handle' &&
				!(tab === 'settings' && hasControl(setting)),
		),
	);
	const addressOf = (which: typeof tab, handle = builder.view.handle) =>
		`/admin/forms/${handle}${which === 'settings' ? '/settings' : ''}`;
	async function save(deletes?: number) {
		const isSaved = await builder.save(deletes);
		if (isSaved && builder.view.handle !== view.handle) {
			await goto(addressOf(tab), { replaceState: true });
		}
		if (!isSaved && builder.errorTab) {
			// The mistake can be on the other tab.
			if (builder.errorTab !== tab) await goto(addressOf(builder.errorTab));
			builder.focusError();
		}
		return isSaved;
	}
	const tabs = $derived([addressOf('fields'), addressOf('settings')]);
	const usedText = $derived(
		usage && (usage.uses.length > 0 ? usedOn(usage.uses) : usage.restricted ? 'Usage' : 'Not used'),
	);
</script>

<LeaveGuard
	dirty={dirty && !gone}
	thing="form"
	stays={({ pathname }) => tabs.includes(pathname)}
	ondiscard={() => builder.discard()}
/>

{#if previewing}
	<FormPreview
		handle={saved.handle}
		title={builder.title}
		fields={builder.draft.fields}
		{dirty}
		onclose={() => {
			previewing = false;
			void builder.focus('form-preview');
		}}
	/>
{:else}
	<PageHeader
		title={saved.title}
		context="Forms"
		back="/admin/forms"
		note={[
			count(builder.fields.length, 'field'),
			...(builder.view.submissions === undefined
				? []
				: [count(builder.view.submissions, 'submission')]),
		].join(' · ')}
		aside={usedText ? about : undefined}
	>
		{#if dirty}
			<p class="self-center text-xs text-muted-foreground" role="status">Unsaved changes</p>
		{/if}
		<ActionsMenu label="Form actions" variant="outline">
			<MenuItem onSelect={() => uses?.show(saved)}>View usage</MenuItem>
			{#if mayEdit}
				<MenuItem onSelect={() => (copying = true)}>Copy form</MenuItem>
				<MenuItem danger onSelect={() => uses?.ask(saved)}>Delete form</MenuItem>
			{/if}
		</ActionsMenu>
		<Button id="form-preview" variant="outline" onclick={() => (previewing = true)}>Preview</Button>
		{#if mayEdit}
			<Button variant="outline" disabled={!dirty} onclick={() => (discarding = true)}>
				Discard
			</Button>
			<Button disabled={!dirty || builder.saving || builder.conflict} onclick={() => save()}>
				Save changes
			</Button>
		{/if}
	</PageHeader>
	{#if mayEdit || view.submissions !== undefined}
		<FormTabs
			handle={saved.handle}
			current={tab}
			mayManage={mayEdit}
			seesSubmissions={view.submissions !== undefined}
		/>
	{/if}
	<div class="mb-4 flex flex-col gap-4 empty:hidden">
		{#if builder.conflict}
			<Alert title="Somebody changed this form">
				<p>Your changes are not saved, and theirs are kept. Load the form again to go on.</p>
				<Button variant="outline" size="sm" class="mt-2" onclick={onreload}>
					Discard mine and load
				</Button>
			</Alert>
		{:else if loose.length > 0}
			<Alert title="The form was not saved">
				{#each loose as { setting, message } (setting)}<p>{message}</p>{/each}
			</Alert>
		{:else if builder.failure && builder.failure.errors.length === 0}
			<Alert title="The form was not saved">{builder.failure.message}</Alert>
		{/if}
	</div>
	{#if tab === 'settings'}
		<FormSettings {builder} />
	{:else}
		<div class="flex flex-wrap items-start gap-5">
			<FormCanvas {builder} onadd={() => (adding = true)} />
			{#if field}
				{#key field.id}
					<FormInspector {builder} {field} onmove={() => (moving = true)} />
				{/key}
			{/if}
		</div>
	{/if}
{/if}

{#snippet about()}
	<span aria-hidden="true">·</span>
	<button
		type="button"
		class="cursor-pointer hover:text-foreground hover:underline"
		onclick={() => uses?.show(saved)}
	>
		{usedText}
	</button>
{/snippet}

{#if builder.shortened && builder.settings}
	<ShorterRetention
		shortened={builder.shortened}
		settings={builder.settings}
		oncancel={() => {
			builder.shortened = undefined;
			void builder.focus('form-retention-submissions_months');
		}}
		onconfirm={(deletes) => {
			builder.shortened = undefined;
			void save(deletes);
		}}
	/>
{/if}
{#if adding}
	<AddFormField bind:open={adding} onpick={(type) => builder.add(type)} />
{/if}
{#if moving && field}<MoveFormField bind:open={moving} {builder} id={field.id} />{/if}
{#if copying}<NewForm bind:open={copying} forms={[saved]} copyOf={saved.handle} />{/if}
<FormUses
	bind:this={uses}
	ondeleted={() => {
		gone = true;
		void goto('/admin/forms');
	}}
/>
<AlertDialog
	bind:open={discarding}
	title="Discard changes?"
	description="The form goes back to how it was saved."
	confirm="Discard"
	cancel="Keep editing"
	destructive
	onconfirm={() => builder.discard()}
/>
