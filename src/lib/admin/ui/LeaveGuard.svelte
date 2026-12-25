<script lang="ts">
	import { beforeNavigate, goto } from '$app/navigation';
	import AlertDialog from './AlertDialog.svelte';

	interface Props {
		/** There is something to lose. */
		dirty: boolean;
		/** Such as `entry`. */
		thing: string;
		/** Addresses that keep the page and its edits, such as another tab. */
		stays?: (to: URL) => boolean;
		title?: string;
		description?: string;
		confirm?: string;
		/** Offers to save first. True when that worked. */
		onsave?: () => Promise<boolean>;
		/** The person has decided to lose the edits. */
		ondiscard?: () => void;
	}
	let {
		dirty,
		thing,
		stays,
		title = 'Leave without saving?',
		description = `Your latest changes to this ${thing} are not saved and will be lost.`,
		confirm = 'Leave',
		onsave,
		ondiscard,
	}: Props = $props();

	let leave = $state.raw<() => unknown>();
	let leaving = false;
	beforeNavigate(({ cancel, to, type, willUnload, ...navigation }) => {
		if (!dirty || leaving || (to && !willUnload && stays?.(to.url))) return;
		cancel();
		// Closing the tab: the browser asks by itself.
		if (type === 'leave' || !to) return;
		leave = () => {
			leaving = true;
			if ('delta' in navigation && navigation.delta) history.go(navigation.delta);
			else if (willUnload) location.assign(to.url);
			else void goto(to.url);
		};
	});

	function discard() {
		ondiscard?.();
		leave?.();
	}
</script>

<AlertDialog
	bind:open={() => leave !== undefined, (open) => !open && (leave = undefined)}
	{title}
	{description}
	confirm={onsave ? 'Save and leave' : confirm}
	cancel="Stay"
	other={onsave && { label: 'Discard', act: discard }}
	onconfirm={() => {
		if (!onsave) return discard();
		const go = leave;
		void onsave().then((isSaved) => isSaved && go?.());
	}}
/>
