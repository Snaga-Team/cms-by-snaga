<script lang="ts">
	import { adminPath } from '../../admin-path.ts';
	import type { SeoOwner } from '../../server/seo/seo-types.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';

	/** Without a route there are no pages, so there is nothing to set. */
	let { owner, mayRoute }: { owner: SeoOwner; mayRoute: boolean } = $props();
	const isCollection = $derived(owner.kind === 'collections');
</script>

<Alert variant="info" title="Route required">
	Add a public route in the {isCollection ? 'collection' : 'taxonomy'} settings.
</Alert>
{#if mayRoute}
	<Button
		variant="outline"
		class="self-start"
		href="/admin/{isCollection
			? `${adminPath(owner.handle)}?view=settings`
			: `taxonomies/${owner.handle}`}"
	>
		Open {isCollection ? 'collection settings' : 'taxonomy'}
	</Button>
{/if}
