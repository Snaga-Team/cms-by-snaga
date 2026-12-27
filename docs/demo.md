# A public demo

`SNAGA_DEMO=on` opens the whole admin to everybody without sign-in. Visitors look at the screens and the visual editor, and the server refuses every change. Use it for a site made to be shown.

**Never turn it on for a real site.** Visitors see drafts, forms, settings and files that are not public.

## What the site needs

1. The role of the visitors, `roles/demo.yaml`. It may contain only `view` and `design`, and no sections about people and the server: `users`, `roles`, `git`, `utilities`. With anything else, or without the file, the server does not start and says why.

```yaml
title: Demo
sites: all
sections:
  pages: view
  collections: view
  taxonomies: view
  assets: view
  globals: view
  navigation: view
  templates: view
  blueprints: view
  forms: view
  seo: view
  settings: view
seo: [view]
collections:
  pages: [view, design]
  blog: [view, design]
```

2. Made-up authors, if entries have an `author`: `demo/people.yaml`. They only have names, nobody can sign in as one of them. In entries write `author: ada`.

```yaml
- { id: ada, name: Ada Green }
- { id: leo, name: Leo Marin }
```

3. The variables:

| Variable | Value |
| --- | --- |
| `SNAGA_DEMO` | `on` |
| `SNAGA_DEMO_URL` | Optional. Where the link "Get Snaga CMS" in the strip above the admin leads |
| `SNAGA_INDEXING` | `off`, or search engines list the pages of the demo |
| `ADDRESS_HEADER` | Behind a proxy. Without it all visitors share the limits below |

`ORIGIN` and `SNAGA_SECRET` are needed as on any site. Start with an empty `data` folder: no real accounts and submissions should be there.

## What is different

- Email, single sign-on and Git are off, even with their variables set.
- Forms on the site check the answers and say that they were sent, but nothing is kept.
- Nothing in the content is cleaned up: what is in Deleted stays there.
- Visitors do not see each other. What one tries out in a preview is shown only to them.
- One address opens up to 60 entries and sends up to 120 previews in a minute.
- The theme of the admin is kept in the browser. Entries open in Visual.
