# Contact form

The built-in `form` does the job: `/example-contact`. It needs no Svelte component, no registration and no change of `+page.svelte`, so steps 1 to 3 are empty here. It checks answers in the browser and on the server, works without JavaScript and keeps submissions in the CMS.

## The form

[forms/example_contact/form.yaml](forms/example_contact/form.yaml). The folder is the handle, the `id` is what pages refer to:

```yaml
id: e7a2c94f10b6
title: Contact
fields:
  - id: e7a2c94f10c2
    type: email
    handle: email
    label: Email
    required: true
    width: 50
```

Types: `text`, `email`, `textarea`, `number`, `toggle`, `select`, `radio`, `checkboxes`, `consent`.

## 4. YAML

[example-contact.en.yaml](content/pages/example-contact.en.yaml):

```yaml
- id: contact
  component: form
  props:
    form:
      - form: e7a2c94f10b6
    submit: Send message
    success: message
    message: Thank you. We will answer within two workdays.
```

`success: page` with `page: [{ entry: pages/thanks }]` opens a page instead.

## When a component is worth it

When the form stands next to something else in a fixed layout. Give the component a field `{ handle: 'form', type: 'forms', max: 1 }` and let `Form` of the CMS show it:

```svelte
<script lang="ts">
	import type { SiteForm } from '@snaga/cms/server';
	import { Form } from '@snaga/cms/site';

	let { form }: { form?: SiteForm } = $props();
</script>

{#if form}<Form value={form} submit="Send" success="Thank you." />{/if}
```

## 5. Check

`pnpm cms validate`, then open `/example-contact` and send it. The answer is in Forms in the admin.

## Traps

- Ids of the form and of its fields are 12 characters from `a-z0-9`, unique, and never change: submissions are kept by them.
- `notifications` are off here. To get emails set `enabled: true` and `recipients`, and `SMTP_URL` with `SMTP_FROM` in `.env`.
- Submissions are personal data. They lie in `data/`, which is not in Git.
- Do not write your own `<form>` with an action: checks, protection from spam and the storage are in the built-in one.
