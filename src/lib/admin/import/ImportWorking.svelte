<script lang="ts">
	import type { ImportView } from '../../server/import/import-types.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';

	/** What the server does with an import after the transfer, with a way to stop it. */
	interface Props {
		view: ImportView;
		busy: boolean;
		onstop: () => void;
	}
	let { view, busy, onstop }: Props = $props();

	const titles = {
		import: 'The import goes on',
		files: 'Missing files are downloaded',
		publish: 'Entries are published',
		review: 'Entries are sent for review',
		undo: 'The import is being undone',
	};
</script>

{#if view.work}
	<div class="mb-6" role="status">
		<Alert variant="info" title={titles[view.work.kind]}>
			<p>
				{view.work.done} of {view.work.total}. You can close this page, the work goes on.
			</p>
			{#if view.mayManage}
				<p class="mt-2">
					<Button variant="outline" size="sm" disabled={busy} onclick={onstop}>Stop</Button>
				</p>
			{/if}
		</Alert>
	</div>
{/if}
