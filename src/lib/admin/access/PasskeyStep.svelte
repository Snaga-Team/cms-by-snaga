<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { onMount } from 'svelte';
	import { api } from '../api.ts';
	import AuthFrame from './AuthFrame.svelte';
	import { cancelPasskey, usePasskey } from './passkeys.ts';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';

	let { onsignedin, onback }: { onsignedin: () => void; onback: () => void } = $props();

	let message = $state('');
	let waiting = $state(true);

	async function signIn() {
		waiting = true;
		message = '';
		const key = await usePasskey();
		const result = key.ok
			? await api('POST', 'auth/passkey/verify-authentication', { response: key.answer })
			: undefined;
		if (result?.ok) {
			onsignedin();
			return;
		}
		waiting = false;
		const code = (result?.details as { code?: string } | undefined)?.code;
		message = !key.ok
			? key.message
			: code === 'PASSKEY_NOT_FOUND'
				? 'No account uses this passkey. It may have been removed.'
				: code === 'ACCOUNT_DISABLED' || !result?.status || result.status >= 500
					? result!.message
					: 'The passkey was not accepted. Try again.';
	}
	onMount(() => {
		void signIn();
		return cancelPasskey;
	});
</script>

<AuthFrame
	step="02"
	section="Passkey"
	label="Passkey"
	heading="Touch your key."
	decoratedRight={false}
>
	<Card padding={0} class="relative">
		<Corners />
		<div class="flex flex-col gap-6 p-6 sm:p-10">
			<div>
				<h2 class="text-base font-medium">Use your passkey</h2>
				<p class="text-muted-foreground">{location.host} is asking for a passkey.</p>
			</div>
			{#if message}<Alert>{message}</Alert>{/if}
			<div class="flex flex-col items-center gap-4 border p-10">
				<KeyRound class="size-10" aria-hidden="true" />
				<Caption tracked tone="inherit" class="flex items-center gap-2" role="status">
					{#if waiting}
						<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
						Waiting for your passkey
					{:else}
						Not signed in
					{/if}
				</Caption>
			</div>
			<Button size="lg" disabled={waiting} onclick={signIn}>Try again</Button>
		</div>
		<div class="flex justify-center border-t bg-secondary p-6">
			<Button variant="ghost" onclick={onback}>
				<ArrowLeft aria-hidden="true" />
				Use password instead
			</Button>
		</div>
	</Card>
</AuthFrame>
