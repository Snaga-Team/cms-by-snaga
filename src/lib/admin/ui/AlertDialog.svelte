<script lang="ts">
	import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
	import { AlertDialog } from 'bits-ui';
	import type { Snippet } from 'svelte';
	import Button from './Button.svelte';
	import { overlayClass, panelClass } from './overlay.ts';

	interface Props {
		open: boolean;
		title: string;
		description: string;
		confirm: string;
		cancel?: string;
		/** The action cannot be undone. */
		destructive?: boolean;
		/** A third way out, between the two. */
		other?: { label: string; act: () => void } | undefined;
		onconfirm: () => void;
		/** What else to decide before the action. */
		children?: Snippet | undefined;
	}

	let {
		open = $bindable(),
		title,
		description,
		confirm,
		cancel = 'Cancel',
		destructive = false,
		other,
		onconfirm,
		children,
	}: Props = $props();

	/** The action button of bits-ui does not close the dialog by itself. */
	function accept() {
		onconfirm();
		open = false;
	}
</script>

<AlertDialog.Root bind:open>
	<AlertDialog.Portal>
		<AlertDialog.Overlay class={overlayClass} />
		<AlertDialog.Content class={[panelClass, children ? 'max-w-120' : 'max-w-96']}>
			<div class="flex gap-4 p-4">
				<div class="flex size-16 shrink-0 items-center justify-center bg-muted">
					<CircleAlert class="size-8" aria-hidden="true" />
				</div>
				<div>
					<AlertDialog.Title class="text-base font-medium">{title}</AlertDialog.Title>
					<AlertDialog.Description class="mt-1 text-muted-foreground">
						{description}
					</AlertDialog.Description>
				</div>
			</div>
			{#if children}<div class="px-4 pb-4">{@render children()}</div>{/if}
			<div class="flex justify-end gap-2 border-t bg-secondary p-4">
				<AlertDialog.Cancel>
					{#snippet child({ props })}
						<Button variant="outline" {...props}>{cancel}</Button>
					{/snippet}
				</AlertDialog.Cancel>
				{#if other}
					<Button
						variant="outline"
						onclick={() => {
							other.act();
							open = false;
						}}
					>
						{other.label}
					</Button>
				{/if}
				<AlertDialog.Action onclick={accept}>
					{#snippet child({ props })}
						<Button variant={destructive ? 'destructive' : 'primary'} {...props}>{confirm}</Button>
					{/snippet}
				</AlertDialog.Action>
			</div>
		</AlertDialog.Content>
	</AlertDialog.Portal>
</AlertDialog.Root>
