<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import type { SsoView } from '../../server/access/sso.ts';
	import { api } from '../api.ts';
	import AuthFrame from './AuthFrame.svelte';
	import Alert from '../ui/Alert.svelte';
	import Button from '../ui/Button.svelte';
	import Caption from '../ui/Caption.svelte';
	import Card from '../ui/Card.svelte';
	import Corners from '../ui/Corners.svelte';
	import { initially } from '../initially.ts';

	let { sso, returnTo }: { sso: SsoView; returnTo: string } = $props();

	/** Set when the provider has sent the person back without signing them in. */
	let error = $state(new URLSearchParams(location.search).get('error') ?? '');
	const login = $derived(`/admin/login?next=${encodeURIComponent(returnTo)}`);
	let address = $state('');

	const problem = $derived.by(() => {
		switch (error) {
			case 'access_denied':
				return {
					title: `${sso.name} did not let you in`,
					text: `Ask your IT admin to give you access to this site in ${sso.name}, then try again.`,
				};
			case 'signup_disabled':
				return {
					title: 'You have no account here',
					text: `Ask an administrator of this site to invite the email you use in ${sso.name}, then try again.`,
				};
			case 'email_not_found':
				return {
					title: 'Your email is not confirmed',
					text: `${sso.name} did not confirm that the email is yours. Confirm it there, or ask your IT admin.`,
				};
			case 'ACCOUNT_DISABLED':
				return {
					title: 'This account is disabled',
					text: 'Ask an administrator of this site for access.',
				};
			case 'state_mismatch':
			case 'state_not_found':
				return {
					title: 'This sign-in has expired',
					text: 'It took too long or was finished in another tab. Try again.',
				};
			case 'unavailable':
				return {
					title: `${sso.name} does not answer`,
					text: 'Try again in a minute. If it does not help, tell the administrator of this site.',
				};
			default:
				return {
					title: `Something went wrong between this site and ${sso.name}`,
					text: 'Try again. If it does not help, send the code below to the administrator of this site.',
				};
		}
	});

	async function start() {
		error = address = '';
		const result = await api('POST', 'sso', { next: returnTo });
		if (!result.ok) {
			error = 'unavailable';
			return;
		}
		address = result.data.url;
		// Replaced, so that the Back button of the browser does not lead here and away again.
		location.replace(address);
	}
	if (!initially(() => error)) void start();
</script>

<!-- The browser may show the old page again after Back. -->
<svelte:window onpageshow={(event) => event.persisted && location.assign(login)} />

<AuthFrame
	step="11"
	section="Single sign-on"
	label="SSO"
	heading={error ? 'Sign-in failed.' : `Redirecting to ${sso.name}.`}
>
	<Card padding={0} class="relative">
		<Corners />
		<div class="flex flex-col gap-6 p-6 sm:p-10">
			<div>
				<h2 class="text-base font-medium">Single sign-on</h2>
				<p class="text-muted-foreground">
					{sso.name === sso.host ? sso.name : `${sso.name} · ${sso.host}`}
				</p>
			</div>
			{#if error}
				<Alert title={problem.title}>{problem.text}</Alert>
				<Caption tracked class="wrap-anywhere">
					Error {error.slice(0, 60)}
				</Caption>
				<Button size="lg" onclick={start}>
					<RefreshCw aria-hidden="true" />
					Try again
				</Button>
				<Button size="lg" variant="outline" href={login}>
					<KeyRound aria-hidden="true" />
					Sign in another way
				</Button>
			{:else}
				<div
					class="flex flex-col items-center gap-3 border p-6 text-center font-mono text-xs tracking-wide uppercase"
				>
					<p class="flex items-center gap-2" role="status">
						<LoaderCircle class="size-4 animate-spin" aria-hidden="true" />
						Redirecting to {sso.host}
					</p>
					<p class="text-muted-foreground">Nothing happening? Continue manually</p>
				</div>
				<Button size="lg" disabled={!address} onclick={() => location.replace(address)}>
					Continue to {sso.name}
					<ArrowRight aria-hidden="true" />
				</Button>
				<Button size="lg" variant="outline" href={login}>
					<ArrowLeft aria-hidden="true" />
					Cancel
				</Button>
			{/if}
		</div>
	</Card>
</AuthFrame>
