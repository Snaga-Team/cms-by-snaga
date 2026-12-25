<script lang="ts">
	import { layoutKinds, type LayoutArea } from './layout-kinds.ts';
	import TabLinks from '../ui/TabLinks.svelte';

	let { current }: { current: LayoutArea } = $props();
	const tabs = Object.entries(layoutKinds).map(([area, { list }]) => ({
		value: area,
		label: list,
		href: `/admin/${area}`,
	}));
</script>

<TabLinks label="Templates and shared sections" {tabs} {current} />
