<script lang="ts">
	import { sections, toggleAction } from '../../role.ts';
	import { navigation } from '../navigation.ts';
	import {
		describeUsers,
		roleHeadingClass,
		sectionLabels,
		type RoleForm,
	} from './role-form.svelte.ts';
	import { scopes, seoRows, settingsRows, siteNames, submissionRows } from './roles.ts';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import CheckboxRow from '../ui/CheckboxRow.svelte';
	import Table from '../ui/Table.svelte';
	import RoleFullAccess from './RoleFullAccess.svelte';
	import RoleReopen from './RoleReopen.svelte';

	let { form }: { form: RoleForm } = $props();
	/** Theme has no right of its own: it goes with Templates and with the styles of elements. */
	const seesTheme = $derived(
		form.draft.sections.templates !== undefined ||
			Object.values(form.draft.collections).some((actions) => actions.includes('design')),
	);
	/** Neither has Components: it goes with Templates and with what is made of elements. */
	const seesComponents = $derived(
		form.draft.sections.templates !== undefined ||
			Object.values(form.draft.collections).some((actions) => actions.includes('view')),
	);
	const isSeen = (path: (typeof navigation)[number]['items'][number]['path']) =>
		path === '' ||
		(path === 'theme'
			? seesTheme
			: path === 'components'
				? seesComponents
				: form.draft.sections[path] !== undefined);
	const menu = $derived(
		navigation
			.map(({ label, items }) => ({
				label,
				items: items.filter(({ path }) => isSeen(path)),
			}))
			.filter(({ items }) => items.length > 0),
	);
</script>

<div class="flex flex-wrap items-start gap-4">
	<Card as="section" padding={6} class="min-w-0 flex-[1_1_40rem]">
		<h2 class={[roleHeadingClass, 'mb-4']}>Access by section</h2>
		<Table label="Access by section" plain dense>
			{#snippet head()}
				<th>Section</th>
				<th class="w-1/8">View</th>
				<th class="w-1/8">Manage</th>
				<th class="w-2/5">Scope</th>
			{/snippet}
			{#each sections as section (section)}
				<tr>
					<th scope="row">{sectionLabels.get(section)}</th>
					<td>
						<Checkbox
							aria-label="{sectionLabels.get(section)}: View"
							disabled={form.locked}
							checked={form.draft.sections[section] !== undefined}
							onCheckedChange={(on) => form.setSection(section, 'view', on)}
						/>
					</td>
					<td>
						{#if section === 'users' || section === 'roles' || section === 'seo'}
							<span
								class="text-muted-foreground"
								aria-label={section === 'seo' ? 'Below' : 'On the Team tab'}
							>
								—
							</span>
						{:else}
							<Checkbox
								aria-label="{sectionLabels.get(section)}: Manage"
								disabled={form.locked}
								checked={form.draft.sections[section] === 'manage'}
								onCheckedChange={(on) => form.setSection(section, 'manage', on)}
							/>
						{/if}
					</td>
					<td class="text-muted-foreground">
						{scopes[section] ?? siteNames(form.draft.sites, form.sites)}
					</td>
				</tr>
			{/each}
		</Table>
		<p class="mt-4 text-muted-foreground">
			The sidebar shows only sections with View enabled. Editing content does not grant permission
			to change its schema.
		</p>
		<h3 class="mt-6 border-t pt-6 text-base font-semibold">Submission permissions</h3>
		<div class="mt-4 flex flex-col gap-3">
			{#each submissionRows as { action, label } (action)}
				{@render right(
					label,
					form.draft.submissions.includes(action),
					(on) => (form.draft.submissions = toggleAction(form.draft.submissions, action, on)),
				)}
			{/each}
		</div>
		{#if form.draft.submissions.length > 0 && !form.draft.sections.forms}<RoleReopen
				{form}
				section="forms"
			/>{/if}
		<p class="mt-4 text-muted-foreground">
			Submissions hold personal data. View and Manage of Forms do not open them.
		</p>
		<h3 class="mt-6 border-t pt-6 text-base font-semibold">SEO permissions</h3>
		<div class="mt-4 flex flex-col gap-3">
			{@render right('View SEO settings', form.draft.sections.seo !== undefined, (on) =>
				form.setSection('seo', 'view', on),
			)}
			{#each seoRows as { action, label } (action)}
				{@render right(
					label,
					form.draft.seo.includes(action),
					(on) => (form.draft.seo = toggleAction(form.draft.seo, action, on)),
				)}
			{/each}
		</div>
		{#if form.draft.seo.length > 0 && !form.draft.sections.seo}<RoleReopen
				{form}
				section="seo"
			/>{/if}
		<p class="mt-4 text-muted-foreground">
			Texts apply only to the selected sites. What all sites share needs access to all of them. SEO
			of an entry follows the permissions of its collection.
		</p>
		<h3 class="mt-6 border-t pt-6 text-base font-semibold">Settings permissions</h3>
		<div class="mt-4 flex flex-col gap-3">
			{#each settingsRows as { action, label } (action)}
				{@render right(
					label,
					form.draft.settings.includes(action),
					(on) =>
						(form.draft.settings = on
							? [...form.draft.settings, action]
							: form.draft.settings.filter((one) => one !== action)),
				)}
			{/each}
		</div>
		{#if form.draft.settings.length > 0 && !form.draft.sections.settings}<RoleReopen
				{form}
				section="settings"
			/>{/if}
		<p class="mt-4 text-muted-foreground">
			Both let a person run code on the site, which amounts to full access to the CMS. Manage of
			Settings does not include them.
		</p>
		{#if form.runsCode}<div class="mt-4"><RoleFullAccess /></div>{/if}
	</Card>
	<Card as="section" padding={6} class="w-80 max-sm:w-full">
		<h2 class={[roleHeadingClass, 'mb-4']}>Menu preview</h2>
		<div class="px-3.5">
			{#each menu as { label, items }, index (index)}
				{#if label}
					<Caption as="h3" tracked class="pt-4 pb-1">
						{label}
					</Caption>
				{/if}
				<ul aria-label={label}>
					{#each items as item (item.path)}
						<li class="flex h-8 items-center gap-2.5 font-medium text-muted-foreground">
							<item.icon class="size-4 shrink-0" aria-hidden="true" />
							{item.label}
						</li>
					{/each}
				</ul>
			{/each}
		</div>
		{#if form.users}
			<p class="mt-4 text-muted-foreground">
				{describeUsers(form.users)} Their menu changes after you save.
			</p>
		{/if}
	</Card>
</div>

{#snippet right(label: string, checked: boolean, onchange: (on: boolean) => void)}
	<CheckboxRow
		class="w-fit font-medium"
		disabled={form.locked}
		{checked}
		onCheckedChange={onchange}
	>
		{label}
	</CheckboxRow>
{/snippet}
