<script lang="ts">
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Globe from '@lucide/svelte/icons/globe';
	import Link from '@lucide/svelte/icons/link';
	import Play from '@lucide/svelte/icons/play';
	import Button from '../ui/Button.svelte';
	import PopoverPanel from '../ui/PopoverPanel.svelte';
	import Switch from '../ui/Switch.svelte';

	interface Props {
		open: boolean;
		/** The site takes the whole workspace and works as for a visitor. */
		previewing: boolean;
		/** Of the page with the working copy. Undefined: it has none, or it is not known yet. */
		href: string | undefined;
		liveAddress: string | undefined;
		/** Undefined: there is no saved page to share, or the person may not. */
		onshare?: (() => void) | undefined;
	}
	let {
		open = $bindable(),
		previewing = $bindable(),
		href,
		liveAddress,
		onshare,
	}: Props = $props();
</script>

<PopoverPanel bind:open title="Preview" align="end">
	{#snippet trigger(props)}
		<Button {...props} id="preview" variant="ghost" size="icon" aria-label="Preview">
			<Play aria-hidden="true" />
		</Button>
	{/snippet}
	<div class="flex flex-col gap-3 p-4">
		<label class="flex min-h-8 cursor-pointer items-center justify-between gap-4 font-medium">
			Interact with site
			<Switch
				bind:checked={
					() => previewing,
					(next) => {
						previewing = next;
						open = false;
					}
				}
			/>
		</label>
		{#if href}
			<Button variant="outline" class="justify-start!" {href} target="_blank" data-sveltekit-reload>
				<ExternalLink aria-hidden="true" />
				Open in new tab
			</Button>
		{/if}
		{#if onshare}
			<Button
				variant="outline"
				class="justify-start!"
				onclick={() => {
					open = false;
					onshare();
				}}
			>
				<Link aria-hidden="true" />
				Share preview link
			</Button>
		{/if}
		{#if liveAddress}
			<Button
				variant="outline"
				class="justify-start!"
				href={liveAddress}
				target="_blank"
				data-sveltekit-reload
			>
				<Globe aria-hidden="true" />
				View live site
			</Button>
		{/if}
	</div>
</PopoverPanel>
