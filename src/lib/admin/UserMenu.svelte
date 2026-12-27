<script lang="ts">
	import { goto } from '$app/navigation';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Monitor from '@lucide/svelte/icons/monitor';
	import Moon from '@lucide/svelte/icons/moon';
	import Sun from '@lucide/svelte/icons/sun';
	import { DropdownMenu as Menu } from 'bits-ui';
	import { toast } from 'svelte-sonner';
	import type { AdminData } from '../server/handle.ts';
	import { signOut } from './api.ts';
	import { isDemo } from './demo.ts';
	import Caption from './ui/Caption.svelte';
	import { initialsOf } from './access/users.ts';
	import { chooseTheme, preferences } from './utilities/preferences.svelte.ts';
	import PreferencesDialog from './utilities/PreferencesDialog.svelte';
	import DropdownMenu from './ui/DropdownMenu.svelte';
	import MenuItem from './ui/MenuItem.svelte';
	import MenuSeparator from './ui/MenuSeparator.svelte';

	let { user }: { user: NonNullable<AdminData['user']> } = $props();

	let isOpen = $state(false);
	const initials = $derived(initialsOf(user.name));
	const themes = [
		{ value: 'light', label: 'Light', icon: Sun },
		{ value: 'dark', label: 'Dark', icon: Moon },
		{ value: 'system', label: 'System', icon: Monitor },
	] as const;

	async function logOut() {
		const result = await signOut();
		if (!result.ok) toast('Could not log out', { description: result.message });
	}
</script>

<DropdownMenu class="w-70" sideOffset={16}>
	{#snippet trigger(props)}
		<button
			{...props}
			id="account-menu"
			aria-label="Account: {user.name}"
			class="flex h-8 cursor-pointer items-center gap-2 px-1 hover:bg-secondary data-[state=open]:bg-secondary"
		>
			<span class="flex size-6 items-center justify-center bg-muted text-xs text-muted-foreground">
				{initials}
			</span>
			<ChevronDown class="size-4 text-muted-foreground" aria-hidden="true" />
		</button>
	{/snippet}
	<div class="flex items-center gap-2.5 p-2">
		<span
			class="flex size-8 shrink-0 items-center justify-center bg-muted text-muted-foreground"
			aria-hidden="true"
		>
			{initials}
		</span>
		<div class="min-w-0">
			<p class="truncate font-medium">{user.name}</p>
			<Caption class="truncate">
				{isDemo() ? 'View only' : user.roles.join(', ') || 'No role'}
			</Caption>
		</div>
	</div>
	<MenuSeparator flush />
	<Menu.RadioGroup
		bind:value={() => preferences().theme, (next) => void chooseTheme(next)}
		aria-label="Theme"
		class="flex items-center justify-between px-1.5 py-1"
	>
		<span class="font-medium" aria-hidden="true">Theme</span>
		<div class="flex border p-0.5">
			{#each themes as { value, label, icon: Icon } (value)}
				<Menu.RadioItem
					{value}
					aria-label={label}
					title={label}
					closeOnSelect={false}
					class="flex h-5.5 w-7 cursor-pointer items-center justify-center text-muted-foreground outline-ring data-highlighted:outline data-[state=checked]:bg-muted data-[state=checked]:text-foreground"
				>
					<Icon class="size-3.5" aria-hidden="true" />
				</Menu.RadioItem>
			{/each}
		</div>
	</Menu.RadioGroup>
	{#if !isDemo()}
		<MenuSeparator flush />
		<MenuItem class="font-medium" onSelect={() => void goto('/admin/profile')}>
			Manage profile
		</MenuItem>
		<MenuItem class="font-medium" onSelect={() => (isOpen = true)}>Preferences</MenuItem>
		<MenuItem class="font-medium" onSelect={logOut}>Log out</MenuItem>
	{/if}
</DropdownMenu>
{#if isOpen}<PreferencesDialog name={user.name} onclose={() => (isOpen = false)} />{/if}
