<script lang="ts">
	import ViewTabs from './ViewTabs.svelte';

	let { isMobile = $bindable() }: { isMobile: boolean } = $props();
</script>

<ViewTabs
	label="Device"
	options={[
		{ value: 'desktop', label: 'Desktop' },
		{ value: 'mobile', label: 'Mobile' },
	]}
	bind:value={() => (isMobile ? 'mobile' : 'desktop'), (next) => (isMobile = next === 'mobile')}
/>
