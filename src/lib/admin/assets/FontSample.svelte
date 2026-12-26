<!-- A few words in a font of the library, or `fallback` when it cannot be shown. -->
<script lang="ts" module>
	let last = 0;
</script>

<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fontWeight } from '../../asset-types.ts';
	import type { AssetRow } from '../../server/assets/assets-types.ts';

	interface Props {
		asset: AssetRow;
		text: string;
		class?: string;
		fallback: Snippet;
	}
	let { asset, text, class: className, fallback }: Props = $props();

	/** Of this sample only: two files can have the same family inside. */
	const family = `snaga-sample-${++last}`;
	const src = $derived(
		`/admin/api/assets/${asset.container}/files/${asset.id}/font?hash=${asset.hash}`,
	);
	const weight = $derived(asset.font && fontWeight(asset.font));
	const style = $derived(asset.font?.style);
	let stage = $state<'loading' | 'ready' | 'broken'>('loading');

	$effect(() => {
		if (!weight || !style) return;
		let isGone = false;
		stage = 'loading';
		const face = new FontFace(family, `url("${src}")`, { weight, style });
		face.load().then(
			() => {
				if (isGone) return;
				document.fonts.add(face);
				stage = 'ready';
			},
			() => {
				if (!isGone) stage = 'broken';
			},
		);
		return () => {
			isGone = true;
			document.fonts.delete(face);
		};
	});
</script>

{#if !asset.font || stage === 'broken'}
	{@render fallback()}
{:else if stage === 'ready'}
	<span
		aria-hidden="true"
		data-font-sample
		class={['text-foreground', className]}
		style:font-family={family}
		style:font-weight={Math.min(Math.max(400, asset.font.minWeight), asset.font.maxWeight)}
		style:font-style={style}
	>
		{text}
	</span>
{/if}
