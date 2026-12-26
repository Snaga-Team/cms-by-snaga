<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Clock from '@lucide/svelte/icons/clock';
	import Globe from '@lucide/svelte/icons/globe';
	import Plus from '@lucide/svelte/icons/plus';
	import { DropdownMenu as Menu } from 'bits-ui';
	import type { LocaleStatus } from '../../server/content/content-types.ts';
	import { localeName } from './draft-form.svelte.ts';
	import Button from '../ui/Button.svelte';
	import DropdownMenu, { menuItemClass } from '../ui/DropdownMenu.svelte';
	import { statuses } from '../ui/StatusBadge.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';

	/** The languages of an entry with what is left in each, and the ways to translate it. */
	interface Props {
		locale: string;
		originLocale: string;
		locales: LocaleStatus[];
		/** Undefined: there is no canvas to draw it on. */
		overlay: boolean | undefined;
		onoverlay: (on: boolean) => void;
		/** Brings the list of what is left to the screen. */
		onmanage: () => void;
	}
	let { locale, originLocale, locales, overlay, onoverlay, onmanage }: Props = $props();

	const stateOf = ({ locale, status, outdated, missing = 0 }: LocaleStatus) => {
		if (locale === originLocale) return { text: 'Origin', icon: Globe };
		if (!status) return { text: 'Not created', icon: Plus };
		const left = [outdated && 'Outdated', missing > 0 && `${missing} missing`].filter(Boolean);
		if (left.length > 0) return { text: left.join(', '), icon: outdated ? Clock : CircleAlert };
		return { text: statuses[status].label, icon: CircleCheck };
	};
	let isManaging = false;
</script>

<DropdownMenu
	class="w-72"
	onCloseAutoFocus={(event) => {
		if (!isManaging) return;
		// The list takes the focus.
		event.preventDefault();
		isManaging = false;
		onmanage();
	}}
>
	{#snippet trigger(props)}
		<Button {...props} variant="ghost" aria-label="Locale: {localeName(locale)}">
			<Globe aria-hidden="true" />
			{locale.toUpperCase()}
			<ChevronDown class="max-sm:hidden" aria-hidden="true" />
		</Button>
	{/snippet}
	{#each locales as item (item.locale)}
		{const { text, icon: Icon } = $derived(stateOf(item))}
		<MenuItem class="min-h-8 aria-[current=page]:bg-muted">
			{#snippet child({ props })}
				<a
					{...props}
					href="?locale={item.locale}"
					aria-current={item.locale === locale ? 'page' : undefined}
				>
					<Icon class="size-4 shrink-0" aria-hidden="true" />
					{localeName(item.locale)} · {text}
				</a>
			{/snippet}
		</MenuItem>
	{/each}
	<MenuSeparator />
	{#if overlay !== undefined}
		<Menu.CheckboxItem
			class={[menuItemClass, 'min-h-8 justify-between']}
			closeOnSelect={false}
			bind:checked={() => overlay, onoverlay}
		>
			{#snippet children({ checked })}
				Translation overlay
				<span class="text-muted-foreground" aria-hidden="true">{checked ? 'On' : 'Off'}</span>
			{/snippet}
		</Menu.CheckboxItem>
	{/if}
	<MenuItem class="min-h-8" onSelect={() => (isManaging = true)}>Manage translations</MenuItem>
</DropdownMenu>
