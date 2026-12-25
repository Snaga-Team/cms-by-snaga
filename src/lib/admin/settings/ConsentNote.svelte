<script lang="ts">
	import type { ConsentCategory } from '../../scripts.ts';
	import Alert from '../ui/Alert.svelte';

	/** What has to happen on the site before it loads. */
	interface Props {
		category: ConsentCategory;
		/** Name of what asks visitors, from the config of the site. */
		provider: string | undefined;
		what: string;
	}
	let { category, provider, what }: Props = $props();
</script>

{#if category === 'essential'}
	<Alert variant="info" title="Loads without consent">
		Choose Essential only for what the site cannot work without.
	</Alert>
{:else if provider}
	<Alert variant="info" title="Waiting for consent">
		{what} starts only after {provider} sends approval.
	</Alert>
{:else}
	<Alert variant="warning" title="{what} blocked">
		No consent provider is connected. A developer connects one to the site.
	</Alert>
{/if}
