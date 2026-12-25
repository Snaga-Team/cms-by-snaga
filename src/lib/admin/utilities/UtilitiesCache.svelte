<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { formatSize } from '../../asset-types.ts';
	import type { Cache } from '../../server/utilities/utilities-api.ts';
	import type { UtilitiesView } from '../../server/utilities/utilities-types.ts';
	import { api } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import AlertDialog from '../ui/AlertDialog.svelte';
	import Button from '../ui/Button.svelte';
	import Card from '../ui/Card.svelte';
	import Field from '../ui/Field.svelte';
	import Select from '../ui/Select.svelte';

	interface Props {
		view: UtilitiesView;
		onchange: (view: UtilitiesView) => void;
		/** The rights are not what they were when the screen was opened. */
		onrefused: () => void;
	}
	let { view, onchange, onrefused }: Props = $props();

	let chosen = $state<Cache>('pictures');
	let asks = $state(false);
	let busy = $state(false);
	let message = $state('');

	const about = $derived({
		pictures: {
			label: 'Resized pictures',
			holds: `${count(view.pictures.count, 'file')}, ${formatSize(view.pictures.bytes)}`,
			title: 'Clear resized pictures?',
			effect:
				'Originals stay. Each size is made again when somebody opens it, so the first visits are slower.',
		},
		files: {
			label: 'Content files in memory',
			holds: count(view.files.count, 'file'),
			title: 'Clear content files in memory?',
			effect: 'The files themselves stay. The next visit reads them from the disk again.',
		},
	});
	const options = $derived(
		(Object.keys(about) as Cache[]).map((value) => ({ value, label: about[value].label })),
	);

	async function clear() {
		busy = true;
		message = '';
		const result = await api('POST', 'utilities/cache', { cache: chosen });
		busy = false;
		if (result.ok) {
			onchange(result.data);
			toast.success('Cache cleared');
			return;
		}
		message = result.message;
		if (result.status === 403 || result.status === 404) onrefused();
	}
</script>

<Card as="section" aria-labelledby="cache-title">
	<h2 id="cache-title" class="mb-4 text-base font-semibold">Cache</h2>
	<div class="flex flex-col gap-4">
		{#if message}<Alert title="The cache was not cleared">{message}</Alert>{/if}
		<Field id="cache-kind" label="Cache" hint="{about[chosen].holds}, for all languages">
			{#snippet children(control)}
				<Select
					{...control}
					class="w-full"
					bind:value={() => chosen, (next) => (chosen = next as Cache)}
					{options}
				/>
			{/snippet}
		</Field>
		{#if view.mayManage}
			<Button variant="outline" class="w-fit" disabled={busy} onclick={() => (asks = true)}>
				Clear cache
			</Button>
		{/if}
	</div>
</Card>

<AlertDialog
	bind:open={asks}
	title={about[chosen].title}
	description={about[chosen].effect}
	confirm="Clear cache"
	onconfirm={clear}
/>
