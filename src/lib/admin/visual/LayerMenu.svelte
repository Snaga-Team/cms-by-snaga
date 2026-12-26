<script lang="ts">
	import EllipsisVertical from '@lucide/svelte/icons/ellipsis-vertical';
	import { DropdownMenu as Menu } from 'bits-ui';
	import { wrappers } from '../../arrangement.ts';
	import { CHILDREN, labelOfComponent } from '../../composition.ts';
	import type { DraftForm } from '../content/draft-form.svelte.ts';
	import { nodesOf, type ChosenElement } from './elements.ts';
	import type { Structure } from './structure.svelte.ts';
	import DropdownMenu, { menuItemClass } from '../ui/DropdownMenu.svelte';
	import MenuItem from '../ui/MenuItem.svelte';
	import MenuSeparator from '../ui/MenuSeparator.svelte';

	/** What can be done with a layer. */
	interface Props {
		form: DraftForm;
		element: ChosenElement;
		structure: Structure;
	}
	let { form, element, structure }: Props = $props();
	const { path, field, node, label } = $derived(element);
	const around = $derived(wrappers(field.components, nodesOf(form, field), node.id));
	const hasInside = $derived((node.slots?.[CHILDREN]?.length ?? 0) > 0);
	const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
	const command = isMac ? '⌘' : 'Ctrl+';
</script>

{#snippet item(name: string, run: () => void, { keys = '', disabled = false, danger = false } = {})}
	<MenuItem class="justify-between gap-4" {danger} {disabled} onSelect={run}>
		{name}
		{#if keys}<kbd class="font-mono text-xs text-muted-foreground">{keys}</kbd>{/if}
	</MenuItem>
{/snippet}

<DropdownMenu
	class="w-56"
	onCloseAutoFocus={(event) => {
		// The button is small and hidden again, so the layer itself gets the focus.
		event.preventDefault();
		if (document.activeElement === document.body) structure.focusLayer(path);
	}}
>
	{#snippet trigger(props)}
		<!-- Shift+F10 on the layer opens it from the keyboard. -->
		<button
			{...props}
			type="button"
			tabindex="-1"
			data-menu
			aria-label="Actions for {label}"
			class="flex h-6 w-0 shrink-0 cursor-pointer items-center justify-center overflow-hidden text-muted-foreground group-focus-within:w-6 group-hover:w-6 hover:text-foreground data-[state=open]:w-6"
		>
			<EllipsisVertical class="size-4" aria-hidden="true" />
		</button>
	{/snippet}
	{@render item('Rename', () => (structure.renaming = path), { keys: 'Enter' })}
	{@render item('Duplicate', () => structure.duplicate(path), { keys: `${command}D` })}
	{@render item('Copy', () => structure.copy(path), { keys: `${command}C` })}
	{@render item('Paste', () => structure.paste(path), {
		keys: `${command}V`,
		disabled: !structure.hasCopied,
	})}
	<MenuSeparator />
	<Menu.Sub>
		<Menu.SubTrigger
			disabled={around.length === 0}
			class={[menuItemClass, 'justify-between data-[state=open]:bg-accent']}
		>
			Wrap in <span aria-hidden="true">›</span>
		</Menu.SubTrigger>
		<Menu.SubContent
			class="z-50 max-h-80 min-w-40 overflow-y-auto border bg-popover p-1 text-popover-foreground outline-none"
		>
			{#each around as component (component)}
				{@render item(labelOfComponent(field.components, component), () =>
					structure.wrap(path, component),
				)}
			{/each}
		</Menu.SubContent>
	</Menu.Sub>
	{@render item('Unwrap', () => structure.unwrap(path), { disabled: !hasInside })}
	{@render item('Move to…', () => (structure.moving = path))}
	<MenuSeparator />
	{@render item(structure.hidden.has(path) ? 'Show in my editor' : 'Hide in my editor', () =>
		structure.toggleHidden(path),
	)}
	{@render item('Lock…', () => (structure.locking = path))}
	<MenuSeparator />
	{@render item('Delete', () => void structure.remove(path), { keys: 'Del', danger: true })}
</DropdownMenu>
