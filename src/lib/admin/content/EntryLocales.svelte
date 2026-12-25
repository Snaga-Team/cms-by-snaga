<script lang="ts">
	import type { LocaleStatus } from '../../server/content/content-types.ts';
	import LocaleBadge from '../ui/LocaleBadge.svelte';
	import { statuses } from '../ui/StatusBadge.svelte';

	interface Props {
		locales: Pick<LocaleStatus, 'locale' | 'status' | 'outdated'>[];
		/** For things that are only translated or not. */
		meanings?: { present: string; missing: string };
	}
	let { locales, meanings }: Props = $props();
	const meaningOf = (status: LocaleStatus['status']) => {
		if (meanings) return status ? meanings.present : meanings.missing;
		return status ? statuses[status].label : 'Missing';
	};
	const textOf = ({ locale, status, outdated }: Props['locales'][number]) =>
		`${locale.toUpperCase()}: ${meaningOf(status)}${outdated ? ', outdated' : ''}`;

	const SHOWN = 3;
	const hidden = $derived(locales.slice(SHOWN));
	const text = $derived(hidden.map(textOf).join(', '));
</script>

<span class="flex items-center gap-1">
	{#each locales.slice(0, SHOWN) as { locale, status, outdated } (locale)}
		<LocaleBadge {locale} {status} {outdated} meaning={meaningOf(status)} />
	{/each}
	{#if hidden.length > 0}
		<!-- Above the link of the row, so that the hint works. -->
		<span
			title={text}
			class={[
				'relative z-1 inline-flex h-5.5 items-center px-1.5 font-mono text-xs',
				hidden.some(({ outdated }) => outdated)
					? 'bg-warning-subtle text-warning-subtle-foreground'
					: 'bg-secondary text-muted-foreground',
			]}
		>
			<span aria-hidden="true">+{hidden.length}</span>
			<span class="sr-only">{text}</span>
		</span>
	{/if}
</span>
