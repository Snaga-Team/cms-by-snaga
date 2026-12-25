<script lang="ts">
	import { toast } from 'svelte-sonner';
	import type { ErasePlan } from '../../server/forms/submissions-types.ts';
	import { api, type ApiResult } from '../api.ts';
	import { count } from '../format.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Dialog from '../ui/Dialog.svelte';
	import Skeleton from '../ui/Skeleton.svelte';
	import TableState from '../ui/TableState.svelte';

	/** Clears the answers of one person in all forms. The submissions stay. */
	interface Props {
		handle: string;
		onerased: () => void;
	}
	let { handle, onerased }: Props = $props();

	let open = $state(false);
	let id = $state('');
	let result = $state.raw<ApiResult<ErasePlan>>();
	let message = $state('');
	let busy = $state(false);
	const plan = $derived(result?.ok ? result.data : undefined);
	const path = $derived(`forms/${handle}/submissions/${id}/erase` as const);

	export function ask(submission: string) {
		id = submission;
		result = undefined;
		message = '';
		open = true;
		void load();
	}
	async function load() {
		result = await api('GET', path);
	}
	async function erase() {
		if (busy || !plan) return;
		busy = true;
		message = '';
		const answer = await api('POST', path, { seen: plan.seen });
		if (answer.ok) {
			open = false;
			toast.success(`Personal data erased in ${count(answer.data.erased, 'submission')}`);
			onerased();
		} else {
			message = answer.message;
			if (answer.status === 409) await load();
		}
		busy = false;
	}
</script>

<Dialog
	bind:open={() => open, (next) => !busy && (open = next)}
	title={plan?.email ? `Erase personal data for ${plan.email}?` : 'Erase personal data?'}
	description="This cannot be undone. Emails already sent stay in recipients’ inboxes."
	class="max-w-140"
>
	{#if message}<div class="mb-4"><Alert>{message}</Alert></div>{/if}
	{#if result && !result.ok}
		<TableState title="Unable to check submissions" message={result.message} onretry={load} />
	{:else if !plan}
		<Skeleton class="h-32 w-full" />
	{:else}
		<dl class="[&>div]:flex [&>div]:justify-between [&>div]:gap-6 [&>div]:border-b [&>div]:py-3">
			<div>
				<dt>{plan.email ? 'Submissions with this email' : 'Submissions'}</dt>
				<dd class="text-muted-foreground">{plan.total}</dd>
			</div>
			<div>
				<dt>Forms</dt>
				<dd class="text-right text-muted-foreground">{plan.forms.join(', ')}</dd>
			</div>
			<div>
				<dt>Kept without personal data</dt>
				<dd class="text-right text-muted-foreground">Date, form and language</dd>
			</div>
		</dl>
	{/if}
	{#snippet footer()}
		<Button variant="outline" onclick={() => (open = false)}>Cancel</Button>
		<Button variant="destructive" onclick={erase} disabled={!plan || busy}>Erase data</Button>
	{/snippet}
</Dialog>
