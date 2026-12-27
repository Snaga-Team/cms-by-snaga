<script lang="ts">
	import { loaded, type Loader } from '../lazy.svelte.ts';
	import Alert from './Alert.svelte';
	import Button from './Button.svelte';
	import Skeleton from './Skeleton.svelte';

	interface Props {
		/** Must be the same function each time: what it gave is kept by it. */
		load: Loader;
		props?: Record<string, unknown>;
		/** Takes the whole window: there is no header and menu around. */
		fullscreen?: boolean;
	}
	let { load, props = {}, fullscreen = false }: Props = $props();

	const Screen = $derived(loaded.get(load));
	let isSlow = $state(false);
	let hasFailed = $state(false);

	$effect(() => {
		const wanted = load;
		isSlow = hasFailed = false;
		if (loaded.has(wanted)) return;
		let isWanted = true;
		// A fast load shows nothing, so that the outline does not flash.
		const timer = setTimeout(() => (isSlow = true), 150);
		wanted().then(
			(module) => loaded.set(wanted, module.default),
			(error: unknown) => {
				console.error(error);
				if (isWanted) hasFailed = true;
			},
		);
		return () => {
			isWanted = false;
			clearTimeout(timer);
		};
	});
</script>

<svelte:head>
	{#if !Screen && hasFailed}<title>Unable to load · Snaga CMS</title>{/if}
</svelte:head>

{#if Screen}
	<Screen {...props} />
{:else}
	<div class={{ 'h-(--screen) bg-page pt-22': fullscreen }}>
		{#if hasFailed}
			<div class="mx-auto flex max-w-90 flex-col items-center gap-2 px-6 py-10">
				<!-- A reload, not another try: the browser may remember a file that failed. -->
				<Alert title="Unable to load this screen">
					Check the connection and reload the page. The admin may have been updated.
				</Alert>
				<Button onclick={() => location.reload()}>Reload</Button>
			</div>
		{:else if isSlow}
			<div class="mx-auto flex max-w-250 flex-col gap-6 p-8" role="status" aria-label="Loading">
				<Skeleton class="w-80" />
				{#each { length: 4 } as _, index (index)}<Skeleton class="h-10 w-full" />{/each}
			</div>
		{/if}
	</div>
{/if}
