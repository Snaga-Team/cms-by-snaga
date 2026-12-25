<!-- The container and its folders. -->
<script lang="ts">
	import type { AssetsList } from './assets-list.svelte.ts';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import Label from '../ui/Label.svelte';
	import Select from '../ui/Select.svelte';
	import Skeleton from '../ui/Skeleton.svelte';

	let { list }: { list: AssetsList } = $props();
</script>

<Card padding={4} class="relative">
	<Label for="container">Container</Label>
	<Select
		id="container"
		class="mt-2 w-full"
		value={list.container?.handle ?? ''}
		options={(list.library?.containers ?? []).map(({ handle, title }) => ({
			value: handle,
			label: title,
		}))}
		onchange={(handle) =>
			list.clear({ container: handle, folder: '', file: '', type: '', missing: '' })}
	/>
	<nav aria-label="Folders" class="mt-3">
		<Caption tracked class="mb-2">Folders</Caption>
		{#if list.container}
			<ul class="flex flex-col gap-1">
				{@render folderLink('', `All ${list.container.title.toLowerCase()}`, 0)}
				{#each list.library?.folders ?? [] as path (path)}
					{@render folderLink(path, path.split('/').at(-1)!, path.split('/').length - 1)}
				{/each}
			</ul>
		{:else}
			<Skeleton class="w-32" />
		{/if}
	</nav>
	<Corners />
</Card>

{#snippet folderLink(path: string, label: string, depth: number)}
	<li style:padding-left="{depth * 0.75}rem">
		<a
			href={list.openFolder(path)}
			aria-current={path === list.folder ? 'page' : undefined}
			data-sveltekit-reset="false"
			class="inline-flex min-h-7 max-w-full items-center px-2.5 py-1 font-medium wrap-anywhere hover:bg-muted aria-[current=page]:bg-secondary"
		>
			{label}
		</a>
	</li>
{/snippet}
