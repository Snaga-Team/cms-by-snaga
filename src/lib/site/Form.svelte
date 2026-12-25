<script lang="ts">
	import { onMount, tick, untrack } from 'svelte';
	import { labelOf } from '../blueprint-draft.ts';
	import { statesOf } from '../conditions.ts';
	import {
		asRaw,
		isTick,
		newFormId,
		NEXT_INPUT,
		REQUEST_INPUT,
		TRAP_INPUT,
		widthOfField,
		type FormField,
	} from '../form-fields.ts';
	import type { FormAnswer, SiteForm } from '../server/forms/public-forms.ts';

	/**
	 * A form that visitors fill in. It works without JavaScript: then the page comes back with the
	 * errors. The server checks everything again.
	 */
	interface Props {
		/** What `cms.findForms` has found. */
		value: SiteForm;
		/** What to say when it is sent. */
		success?: string | undefined;
		/** Path of the page to open instead. */
		next?: string | undefined;
		/** Text of the button. */
		submit?: string | undefined;
		/** Classes of the parts `root` and `button`. */
		styles?: Record<string, string>;
	}
	let { value: form, success, next, submit, styles = {} }: Props = $props();

	const uid = $props.id();
	let element = $state<HTMLFormElement>();
	let result = $state<HTMLElement>();
	// What the server gives is only the start. The page can load its data again while a person types.
	let values = $state(untrack(() => ({ ...form.values })));
	let errors = $state.raw(untrack(() => form.errors));
	let message = $state(untrack(() => form.message));
	let sent = $state(untrack(() => form.sent));
	let request = $state(untrack(() => form.request));
	let busy = $state(false);
	let hasScript = $state(false);
	onMount(() => {
		hasScript = true;
		// The page may come from a cache, the same for everyone.
		request = newFormId();
	});

	const states = $derived(
		statesOf(
			{ fields: form.fields.map((field) => ({ ...field, required: field.required === true })) },
			values,
		),
	);
	const errorOf = ({ handle }: FormField) => errors.find((one) => one.handle === handle)?.message;
	const optionsOf = (field: FormField) => field.options as { value: string; label: string }[];
	const isSeveral = (field: FormField) =>
		field.type === 'checkboxes' || (field.type === 'select' && field.multiple === true);
	const listOf = (field: FormField) => (values[field.handle] ?? []) as string[];
	const set = (field: FormField, value: unknown) => {
		values[field.handle] = value;
		errors = errors.filter(({ handle }) => handle !== field.handle);
	};
	const typeOf = (field: FormField) => {
		const { format } = asRaw(field);
		return ({ phone: 'tel', url: 'url', email: 'email' } as const)[String(format)] ?? 'text';
	};
	/** Without a script a condition cannot switch it off, so then only the server asks for it. */
	const mustFill = (field: FormField) =>
		states.get(field.handle)?.required === true && (hasScript || !field.conditions?.length);

	type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
	const controlOf = (field: FormField) =>
		element?.querySelector<Control>(`[name="${field.id}"]`) ?? undefined;
	async function focusError() {
		await tick();
		const first = form.fields.find((field) => errorOf(field) !== undefined);
		if (first) controlOf(first)?.focus();
	}
	/** What the browser itself finds. It speaks the language of the person. */
	const ownErrors = () =>
		form.fields.flatMap((field) => {
			const control = controlOf(field);
			if (!control || states.get(field.handle)?.hidden || control.validity.valid) return [];
			const message = typeof field.error === 'string' ? field.error : control.validationMessage;
			return [{ handle: field.handle, message }];
		});

	async function send(event: SubmitEvent) {
		event.preventDefault();
		if (busy || !element) return;
		message = undefined;
		errors = ownErrors();
		if (errors.length > 0) return focusError();
		busy = true;
		const answer = await fetch(form.action, {
			method: 'POST',
			body: new FormData(element),
			headers: { accept: 'application/json' },
		})
			.then((response) => response.json() as Promise<Partial<FormAnswer>>)
			.catch((): Partial<FormAnswer> => ({}));
		busy = false;
		if (!answer.sent) {
			errors = answer.errors ?? [];
			message = answer.message ?? 'The form was not sent. Check the connection and try again.';
			return focusError();
		}
		if (next && !form.isTest) return location.assign(next);
		sent = true;
		values = {};
		request = newFormId();
		await tick();
		result?.focus();
	}
</script>

{#snippet note(field: FormField, id: string)}
	{const error = $derived(errorOf(field))}
	{#if field.instructions}
		<p id="{id}-hint" class="snaga-form-hint">{field.instructions}</p>
	{/if}
	{#if error}<p id="{id}-error" class="snaga-form-error">{error}</p>{/if}
{/snippet}

{#snippet input(field: FormField, id: string)}
	{const error = $derived(errorOf(field))}
	{const required = $derived(mustFill(field))}
	{const mark = $derived(states.get(field.handle)?.required ? ' *' : '')}
	{const common = $derived({
		name: field.id,
		'aria-invalid': error ? ('true' as const) : undefined,
		'aria-describedby':
			[field.instructions && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') ||
			undefined,
	})}
	{const text = $derived(String(values[field.handle] ?? ''))}
	{#if isTick(field)}
		<label class="snaga-form-choice">
			<input
				{...common}
				{required}
				type="checkbox"
				role={field.type === 'toggle' ? 'switch' : undefined}
				value="on"
				bind:checked={() => values[field.handle] === true, (on) => set(field, on || undefined)}
			/>
			<span>{labelOf(field)}{mark}</span>
		</label>
		{@render note(field, id)}
	{:else if field.type === 'radio' || isSeveral(field)}
		<fieldset aria-describedby={common['aria-describedby']}>
			<legend>{labelOf(field)}{mark}</legend>
			{#each optionsOf(field) as option (option.value)}
				<label class="snaga-form-choice">
					{#if isSeveral(field)}
						<input
							{...common}
							type="checkbox"
							value={option.value}
							bind:checked={
								() => listOf(field).includes(option.value),
								(on) => {
									const rest = listOf(field).filter((one) => one !== option.value);
									set(field, on ? [...rest, option.value] : rest);
								}
							}
						/>
					{:else}
						<input
							{...common}
							{required}
							type="radio"
							value={option.value}
							checked={text === option.value}
							onchange={() => set(field, option.value)}
						/>
					{/if}
					<span>{option.label}</span>
				</label>
			{/each}
		</fieldset>
		{@render note(field, id)}
	{:else}
		<label for={id}>{labelOf(field)}{mark}</label>
		{#if field.type === 'textarea'}
			<textarea
				{...common}
				{id}
				{required}
				rows={Number(field.rows ?? 4)}
				placeholder={field.placeholder}
				bind:value={() => text, (next) => set(field, next)}></textarea>
		{:else if field.type === 'select'}
			<select {...common} {id} {required} bind:value={() => text, (next) => set(field, next)}>
				<option value="">{field.placeholder ?? ''}</option>
				{#each optionsOf(field) as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		{:else if field.type === 'number'}
			<input
				{...common}
				{id}
				{required}
				type="number"
				min={field.min as number | undefined}
				max={field.max as number | undefined}
				step={(field.step as number | undefined) ?? (field.integer ? 1 : 'any')}
				placeholder={field.placeholder}
				bind:value={
					() => values[field.handle] as number | undefined, (next) => set(field, next ?? undefined)
				}
			/>
		{:else}
			{const type = $derived(typeOf(field))}
			<input
				{...common}
				{id}
				{required}
				{type}
				placeholder={field.placeholder}
				autocomplete={type === 'text' ? undefined : type}
				value={text}
				oninput={({ currentTarget }) => set(field, currentTarget.value)}
			/>
		{/if}
		{@render note(field, id)}
	{/if}
{/snippet}

{#if sent}
	<p
		id="form-{form.id}"
		class={['snaga-form-sent', styles.root]}
		role="status"
		tabindex="-1"
		bind:this={result}
	>
		{success || 'Thank you. Your message was sent.'}
		{#if form.isTest}<small>Preview only · No email or record</small>{/if}
	</p>
{:else}
	<form
		id="form-{form.id}"
		class={['snaga-form', styles.root]}
		method="POST"
		action={form.action}
		aria-label={form.title}
		novalidate={hasScript}
		onsubmit={send}
		bind:this={element}
	>
		{#if message}<p class="snaga-form-message" role="alert">{message}</p>{/if}
		<div class="snaga-form-fields">
			{#each form.fields as field (field.id)}
				{const id = $derived(`${uid}-${field.id}`)}
				<!-- Without a script nothing could show it later, so then it is always seen. -->
				<div
					class="snaga-form-field"
					style={`--snaga-width: ${widthOfField(field)}`}
					hidden={states.get(field.handle)?.hidden}
				>
					{@render input(field, id)}
				</div>
			{/each}
		</div>
		<input type="hidden" name={REQUEST_INPUT} value={request} />
		{#if next}<input type="hidden" name={NEXT_INPUT} value={next} />{/if}
		{#if form.honeypot}
			<div class="snaga-form-trap" aria-hidden="true">
				<label>
					Leave this empty
					<input name={TRAP_INPUT} tabindex="-1" autocomplete="off" />
				</label>
			</div>
		{/if}
		<button class={['snaga-form-button', styles.button]} disabled={busy}>
			{submit || 'Send'}
		</button>
		{#if form.isTest}<small>Preview only · No email or record</small>{/if}
	</form>
	<noscript>
		<style>
			.snaga-form-field[hidden] {
				display: block !important;
			}
		</style>
	</noscript>
{/if}

<style>
	/* `:where` weighs nothing, so any rule of the site is stronger. */
	:global {
		:where(.snaga-form) {
			container-type: inline-size;
			display: flex;
			flex-direction: column;
			align-items: stretch;
			gap: 1rem;
		}
		:where(.snaga-form-fields) {
			display: grid;
			grid-template-columns: repeat(12, minmax(0, 1fr));
			gap: 1rem;
		}
		:where(.snaga-form-field) {
			grid-column: span 12;
		}
		:where(.snaga-form p, .snaga-form fieldset) {
			margin: 0;
			padding: 0;
			border: 0;
		}
		:where(.snaga-form-field > label, .snaga-form legend) {
			display: block;
			margin-bottom: 0.25rem;
			padding: 0;
		}
		:where(.snaga-form label.snaga-form-choice) {
			display: flex;
			align-items: baseline;
			gap: 0.5rem;
		}
		:where(.snaga-form textarea, .snaga-form select),
		:where(.snaga-form-field > input) {
			box-sizing: border-box;
			width: 100%;
			padding: 0.5rem;
			border: 1px solid;
			background: transparent;
			color: inherit;
			font: inherit;
		}
		/* The focused field keeps the ring of the browser. */
		:where(.snaga-form [aria-invalid='true']:not(:focus-visible)) {
			outline: 2px solid;
			outline-offset: -1px;
		}
		:where(.snaga-form-hint, .snaga-form-error, .snaga-form small) {
			font-size: 0.875em;
		}
		:where(.snaga-form-error, .snaga-form-message) {
			font-weight: 600;
		}
		:where(.snaga-form p.snaga-form-hint, .snaga-form p.snaga-form-error) {
			margin-top: 0.25rem;
		}
		:where(.snaga-form-button) {
			align-self: flex-start;
			padding: 0.5rem 1rem;
			border: 1px solid;
			background: transparent;
			color: inherit;
			font: inherit;
			cursor: pointer;
		}
		:where(.snaga-form-sent small) {
			display: block;
		}
		/* Not `display: none`: some programs skip such inputs. */
		.snaga-form-trap {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}
		@container (min-width: 30rem) {
			:where(.snaga-form-field) {
				/* 33 and 66 are thirds. */
				grid-column: span calc(round(var(--snaga-width) * 12 / 100));
			}
		}
	}
</style>
