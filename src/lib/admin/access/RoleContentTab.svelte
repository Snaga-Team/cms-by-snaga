<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { DropdownMenu as Menu } from 'bits-ui';
	import { actions } from '../../role.ts';
	import { hostOf } from '../../sites.ts';
	import { describeUsers, roleHeadingClass, type RoleForm } from './role-form.svelte.ts';
	import { actionLabels, chosenSites, joinNames, siteName } from './roles.ts';
	import Alert from '../ui/Alert.svelte';
	import Card from '../ui/Card.svelte';
	import Checkbox from '../ui/Checkbox.svelte';
	import DropdownMenu, { menuItemClass } from '../ui/DropdownMenu.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';
	import Table from '../ui/Table.svelte';

	let { form }: { form: RoleForm } = $props();
	const excluded = $derived(
		form.draft.sites === 'all'
			? []
			: form.sites.filter(({ locale }) => !form.draft.sites.includes(locale)),
	);
</script>

<Card as="section" padding={6} aria-labelledby="sites-label">
	<p id="sites-label" class="mb-2 font-medium">Sites and locales</p>
	<DropdownMenu class="w-(--bits-dropdown-menu-anchor-width)">
		{#snippet trigger(props)}
			<button
				{...props}
				type="button"
				disabled={form.locked}
				aria-describedby="sites-hint"
				class="control flex h-8 cursor-pointer items-center justify-between gap-2 px-3 text-left disabled:cursor-default"
			>
				<span class="sr-only">Sites and locales:</span>
				<span class="grow truncate">
					{form.draft.sites === 'all'
						? 'All sites'
						: chosenSites(form.draft.sites, form.sites)
								.map((locale) => `${siteName(locale)} · ${locale}`)
								.join(', ') || 'No sites'}
				</span>
				<ChevronDown class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
			</button>
		{/snippet}
		{@render site('All sites', 'Including new ones', form.draft.sites === 'all', (on) =>
			form.setAllSites(on),
		)}
		<MenuSeparator />
		{#each form.sites as { locale, prefix, domain } (locale)}
			{@render site(
				siteName(locale),
				`${locale} · ${domain ? hostOf(domain) : prefix || 'Origin'}`,
				form.draft.sites === 'all' || form.draft.sites.includes(locale),
				(on) => form.setSite(locale, on),
				form.draft.sites === 'all',
			)}
		{/each}
	</DropdownMenu>
	<p id="sites-hint" class="mt-4 text-muted-foreground">
		{#if form.draft.sites !== 'all' && form.draft.sites.length === 0}
			No selection means no site access.
		{:else if excluded.length > 0}
			{joinNames(excluded.map(({ locale }) => siteName(locale)))}
			{excluded.length === 1 ? 'is' : 'are'} excluded. Permissions apply only to the selected sites.
		{:else}
			Permissions apply to {form.draft.sites === 'all'
				? 'all sites, including new ones'
				: 'the selected sites'}.
		{/if}
	</p>
</Card>
<Card as="section" padding={6}>
	<h2 class={[roleHeadingClass, 'mb-4']}>Collection permissions</h2>
	<Table label="Collection permissions" plain>
		{#snippet head()}
			<th>Collection</th>
			{#each actions as action (action)}<th class="w-1/8">{actionLabels[action]}</th>{/each}
		{/snippet}
		{#each form.collections as { handle, title } (handle)}
			<tr>
				<th scope="row">{title}</th>
				{#each actions as action (action)}
					<td>
						<Checkbox
							aria-label="{title}: {actionLabels[action]}"
							disabled={form.locked}
							checked={form.draft.collections[handle]?.includes(action) ?? false}
							onCheckedChange={(on) => form.setAction(handle, action, on)}
						/>
					</td>
				{/each}
			</tr>
		{/each}
	</Table>
	{#if form.draft.sections.collections}
		<p class="mt-4 text-muted-foreground">
			Collections access is enabled. {form.users
				? `${describeUsers(form.users)} Saving changes their access.`
				: ''}
		</p>
	{:else}
		<div class="mt-4">
			<Alert variant="info">
				Collections access is closed, so these permissions do nothing.
				<button
					type="button"
					class="cursor-pointer underline disabled:hidden"
					disabled={form.locked}
					onclick={() => form.setSection('collections', 'view', true)}
				>
					Open the section
				</button>
			</Alert>
		</div>
	{/if}
</Card>

{#snippet site(
	name: string,
	hint: string,
	checked: boolean,
	onchange: (on: boolean) => void,
	disabled = false,
)}
	<Menu.CheckboxItem
		{checked}
		{disabled}
		onCheckedChange={onchange}
		closeOnSelect={false}
		class={[menuItemClass, 'py-1.5']}
	>
		<span
			class={[
				'size-4 shrink-0 border',
				checked
					? 'border-primary bg-primary text-primary-foreground'
					: 'border-input bg-background',
			]}
			aria-hidden="true"
		>
			{#if checked}<Check class="size-3.5" />{/if}
		</span>
		<span class="grow font-medium">{name}</span>
		<span class="text-muted-foreground">{hint}</span>
	</Menu.CheckboxItem>
{/snippet}
