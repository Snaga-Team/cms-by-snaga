<script lang="ts">
	import { DropdownMenu } from 'bits-ui';
	import { menuItemClass } from './DropdownMenu.svelte';

	/** An item of `ActionsMenu` or `DropdownMenu`, with the props of bits-ui. */
	type Props = DropdownMenu.ItemProps & {
		/** Removes or erases something. */
		danger?: boolean;
	};

	let { danger = false, class: className, children, ...rest }: Props = $props();
</script>

<DropdownMenu.Item
	class={[menuItemClass, danger && 'text-danger-text', className]}
	{children}
	{...rest}
/>
