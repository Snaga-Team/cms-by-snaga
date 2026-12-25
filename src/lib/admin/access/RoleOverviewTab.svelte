<script lang="ts">
	import { roleHeadingClass, type RoleForm } from './role-form.svelte.ts';
	import { joinNames, siteNames } from './roles.ts';
	import Badge from '../ui/Badge.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Input from '../ui/Input.svelte';
	import RoleFullAccess from './RoleFullAccess.svelte';

	let { form, onviewusers }: { form: RoleForm; onviewusers: () => void } = $props();
	const opened = $derived(
		form.collections
			.filter(({ handle }) => form.draft.collections[handle]?.length)
			.map((c) => c.title),
	);
</script>

{#if form.runsCode}<RoleFullAccess />{/if}
<Card as="section" padding={6} class="grid gap-4 md:grid-cols-2" aria-label="Name">
	<Field id="role-title" label="Role name" error={form.errorOf('title')}>
		{#snippet children(control)}
			<Input
				{...control}
				bind:value={form.draft.title}
				readonly={!form.may.edit}
				required
				autocomplete="off"
			/>
		{/snippet}
	</Field>
	<dl>
		<dt class="text-muted-foreground">Handle</dt>
		<dd class="mt-2 text-base font-medium">{form.handle}</dd>
	</dl>
	<Field
		id="role-description"
		label="Description"
		error={form.errorOf('description')}
		class="md:col-span-2"
	>
		{#snippet children(control)}
			<Input
				{...control}
				bind:value={form.draft.description}
				readonly={!form.may.edit}
				autocomplete="off"
			/>
		{/snippet}
	</Field>
</Card>
<Card as="section" padding={6}>
	<div class="flex items-center justify-between gap-4">
		<h2 class={roleHeadingClass}>Access summary</h2>
		<Badge class="border-transparent bg-secondary">Custom</Badge>
	</div>
	<dl
		class="mt-4 grid gap-4 md:grid-cols-3 [&_dd]:mt-1.5 [&_dd]:text-base [&_dd]:font-medium [&_dt]:text-muted-foreground"
	>
		<div>
			<dt>Allowed sites</dt>
			<dd>{siteNames(form.draft.sites, form.sites)}</dd>
		</div>
		<div>
			<dt>Collections</dt>
			<dd>{form.draft.sections.collections ? joinNames(opened) || 'None' : 'Section is closed'}</dd>
		</div>
		{#if form.users !== undefined}
			<div>
				<dt>Assigned users</dt>
				<dd>{form.users === 0 ? 'Nobody' : `${form.users} active`}</dd>
			</div>
		{/if}
	</dl>
	{#if form.users !== undefined}
		<div class="mt-4 border-t pt-4">
			<Button variant="outline" onclick={onviewusers}>View users</Button>
		</div>
	{/if}
</Card>
