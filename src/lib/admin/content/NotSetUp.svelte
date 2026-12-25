<script lang="ts">
	import Card from '../ui/Card.svelte';
	import Empty from '../ui/Empty.svelte';
	import PageHeader from '../ui/PageHeader.svelte';
</script>

<!-- The same for a site without pages and for a role that may not see them. -->
<PageHeader title="Pages" context="Content" />
<Card padding={0}>
	<Empty
		title="There are no pages you can see"
		text="Your role does not include them, or the site has no collections/pages.yaml yet."
	/>
</Card>
