<script lang="ts">
	import Button from './ui/Button.svelte';
	import Card from './ui/Card.svelte';
	import PageHeader from './ui/PageHeader.svelte';
</script>

<!-- For users, roles and groups. Says the same whether the object exists or not. -->
<PageHeader title="Access restricted" context="Users">
	<Button variant="outline" href="/admin">Back to dashboard</Button>
</PageHeader>
<Card as="section" padding={6}>
	<h2 class="font-display text-2xl font-semibold">You don’t have permission to view this page</h2>
	<p class="mt-4 text-muted-foreground">Ask a project administrator for access.</p>
</Card>
