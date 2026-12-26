# Forms

This page covers forms that visitors fill in: the definition file, fields, how to put a form on a page, the `<Form>` component, email, and where submissions are.

## Definition

`forms/<handle>/form.yaml`. The handle is the folder name: `^[a-z][a-z0-9_]*$`, up to 60 characters, not `deleted`.

```yaml
# forms/contact/form.yaml
id: "7c1e5a09b3d2"
title: Contact form
fields:
  - id: "4b8f02d61ca7"
    type: text
    handle: name
    label: Name
    required: true
    width: 50
    max_length: 100
  - id: "91d3e7a05f2c"
    type: email
    handle: email
    label: Email
    required: true
    width: 50
    error: Enter a valid email address.
  - id: "c60a4b19e8f5"
    type: select
    handle: subject
    label: Subject
    options:
      - { value: project, label: Project inquiry }
      - { value: other, label: Something else }
  - id: "2fe795d0384b"
    type: textarea
    handle: message
    label: Message
    required: true
    max_length: 5000
    conditions:
      - action: show
        rules:
          - { field: subject, operator: not_empty }
  - id: "a83c16f42e90"
    type: consent
    handle: consent
    label: I agree to be contacted
    required: true
settings:
  notifications:
    enabled: false
    recipients: []
```

- `id` of the form and of every field: 12 characters `a-z0-9`, unique, in quotes. Make one with `openssl rand -hex 6`.
- **Never change an id.** Pages refer to the form by its id, and submissions keep answers by the id of the field. Handles, labels and the order can change.
- A form is live at once. It has no draft.
- A form with a mistake is not on the site at all: the page shows nothing in its place, and the log says `Invalid file …/form.yaml`.

## Fields

| Type         | Settings besides the common ones                                              | Answer          |
| ------------ | ----------------------------------------------------------------------------- | --------------- |
| `text`       | `placeholder`, `min_length`, `max_length`, `format` (`email`, `url`, `phone`) | text            |
| `email`      | `placeholder`, `max_length`                                                   | text            |
| `textarea`   | `placeholder`, `min_length`, `max_length`, `rows`                             | text            |
| `number`     | `placeholder`, `integer`, `min`, `max`, `step`                                | number          |
| `toggle`     |                                                                               | `true`          |
| `select`     | `placeholder`, `options`, `multiple`, `min`, `max`                            | text or a list  |
| `radio`      | `options`                                                                     | text            |
| `checkboxes` | `options`, `min`, `max`                                                       | list            |
| `consent`    |                                                                               | `true`          |

- At most 100 fields. Common: `id`, `type`, `handle`, `label`, `instructions`, `required`, `width`, `conditions`, `error`.
- Unlike blueprints, another setting is an error: `This field has no setting “default”.` Other types too: `A form cannot have fields of the type “date”.` There are no file uploads.
- `width`: 25, 33, 50, 66, 75, 100 (default).
- `conditions` are as in [blueprints.md](blueprints.md#conditions), with `show`, `hide` and `require`. `lock` is refused.
- A required `toggle` or `consent` must be on.

## Settings

`settings` can be left out. When it is there, `notifications` with `enabled` and `recipients` is required.

```yaml
settings:
  notifications:
    enabled: true
    recipients: [office@example.com]
    reply_to: "91d3e7a05f2c"
    subject: "New submission {number} in {form}"
  spam:
    honeypot: true
    rate_limit: true
    per_minute: 5
  retention:
    submissions_months: 12
    spam_days: 30
```

- `recipients`: up to 20. The file is in Git, so think before you put private addresses here. `enabled: true` needs at least one: `Add a recipient`.
- `reply_to`: the **id** of a field with the type `email`.
- `subject` takes only `{form}` and `{number}`. Answers are never in the email; it has a link to the admin.
- `spam`: the values above are the defaults. `per_minute` counts one sender.
- `retention`: older submissions are deleted. Without it they stay.

Emails need `SMTP_URL` and `SMTP_FROM` in the environment, see [configuration.md](configuration.md). Without them submissions are still saved.

## Put a form on a page

### In the Visual Editor

The built-in component `form` needs no code. The value of `form` is a relation, see [fields.md](fields.md#users-and-forms):

```yaml
editor:
  - id: contact-form
    component: form
    props:
      form:
        - form: "7c1e5a09b3d2"
      submit: Send
      success: message
      message: Thank you. We answer within two days.
```

### In your own markup

1. Add a field to the blueprint: `{ handle: form, type: forms, max: 1 }`.
2. Choose the form in the entry: `form: [{ form: "7c1e5a09b3d2" }]`.
3. Load and show it:

```ts
// +page.server.ts
const [form] = await cms.findForms(entry, 'form');
return { form };
```

```svelte
<script lang="ts">
	import { Form } from '@snaga/cms/site';

	let { data } = $props();
</script>

{#if data.form}
	<Form value={data.form} submit="Send" success="Thank you. Your message was sent." />
{/if}
```

`cms.findForms` needs a field: there is no function to take a form by its handle. For a form in the footer put the field in a global set and pass the set: `cms.findForms(contacts, 'form')`.

| Prop      | Meaning                                                              |
| --------- | -------------------------------------------------------------------- |
| `value`   | Required. One form from `cms.findForms`                              |
| `submit`  | Text of the button. `Send` when missing                              |
| `success` | Text after sending                                                   |
| `next`    | Path of a page to open after sending instead. Only on this site      |
| `styles`  | Classes: `{ root: '…', button: '…' }`                                |

## How sending works

- The form goes with POST to the page it stands on, and `cms.handle` in `src/hooks.server.ts` takes it. **Do not write a form action** or an endpoint for it. The page must be rendered by the server, not prerendered.
- It works without JavaScript too: the page comes back with errors, or with the message.
- The server checks all rules again, and skips fields that conditions hide.
- In a preview the form is checked, but nothing is saved and no email is sent.

## Styling

The form has simple styles in `:where()`, so any class of the site is stronger. Parts: `.snaga-form`, `.snaga-form-fields`, `.snaga-form-field`, `.snaga-form-choice`, `.snaga-form-hint`, `.snaga-form-error`, `.snaga-form-message`, `.snaga-form-button`, `.snaga-form-sent`. From a Svelte component use `:global(.snaga-form-button)`.

Never show `.snaga-form-trap`: what fills in that field is marked as spam.

## Languages

A form file has one language: labels and options are plain texts. For another language make another form (`contact_de`, with its own ids) and choose it in the translation of the entry.

## Submissions

Submissions are in the database `data/snaga.db`, table `snaga_submission`. They are personal data:

- never read, print, copy or commit them; `data/` is not in Git;
- people read, export and delete them in the admin, in Forms. The site has no function to read them.

Deleting a field from the form keeps old answers. Deleting a form in the admin moves its folder to `forms/.deleted/`; pages that use it show nothing in its place.
