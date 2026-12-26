# Assets

This page covers files of the site: containers, folders, disks, the description next to each file, references from fields, and how to show pictures and files.

## Containers

A container is `assets/<handle>.yaml` (`^[a-z0-9_-]+$`) and a folder with files, by default `assets/<handle>/`:

```yaml
# assets/images.yaml
title: Images
types: [jpeg, png, webp, avif, gif]
maxSize: 20
```

| Key       | Required | Value                                                                                       |
| --------- | -------- | ------------------------------------------------------------------------------------------- |
| `title`   | yes      | Name in the admin                                                                           |
| `types`   | yes      | Of `jpeg`, `png`, `webp`, `avif`, `gif`, `pdf`, `woff2`. No SVG, no video                   |
| `maxSize` | yes      | Largest upload in megabytes                                                                 |
| `disk`    | no       | Handle of a disk from `snaga.config.ts`. Without it the folder `assets/` of the site        |
| `root`    | no       | Folder on the disk, such as `images/press`. Without it the handle                           |
| `format`  | no       | `webp` (default) or `avif`: what the site gets from new pictures                            |

The key is `maxSize`, not `max_size`; the schema is strict. Do not use the handles `deleted` and `previews`.

SVG icons and logos that are a part of the design belong in the code (`static/` or a component), not here.

## Files and descriptions

> One broken description or container file is an error for **every page with pictures or files**, not only for this file: `Invalid file …/a.jpg.yaml`. Run `pnpm cms validate` after every edit here.

Every file has a description next to it: `<name with extension>.yaml`. **A file without a description is not in the library, and the site cannot use it.**

```text
assets/images/Journal/long-term.jpg
assets/images/Journal/long-term.jpg.yaml
```

```yaml
# assets/images/Journal/long-term.jpg.yaml
id: "5a1d0c7e94b2"
type: jpeg
size: 46673
hash: 5ec0a5283a0ee5b16d7be22f07b681282657511aa478e9817a9f86f2dc0ef11c
width: 2400
height: 1350
alt:
  en: Sunlit concrete walls under a clear sky
  fr: Murs de béton au soleil sous un ciel clair
created: 2026-12-22T12:00:00.000Z
```

| Key                           | Value                                                                                    |
| ----------------------------- | ---------------------------------------------------------------------------------------- |
| `id`                          | 12 characters `0-9a-f`. Fields refer to it. It stays when the file is renamed or moved   |
| `type`, `size`, `hash`        | Type from the list above, bytes, SHA-256 of the file. Required                           |
| `width`, `height`             | Pixels. A picture without them is not shown                                              |
| `created`                     | ISO date and time in UTC. Required                                                       |
| `alt`, `title`, `description` | Texts by locale. The only keys to edit by hand                                           |
| `edit`                        | Crop, focus, format and quality from the image editor                                    |
| `font`, `author`, `changed`, `changedBy` | Written by the CMS                                                            |

Folders inside a container are plain folders. An empty one keeps a `.gitkeep`. Names of folders: letters, digits, spaces, `-` and `_`.

### Add a file

The best way is an upload in the admin: it checks the file, reads the size and finds duplicates. Without the admin, copy the file and write the description yourself:

```sh
f=assets/images/team.jpg
openssl rand -hex 6                 # id
stat -c %s "$f"                     # size, on macOS: stat -f %z
sha256sum "$f"                      # hash, on macOS: shasum -a 256
```

- Always quote `id`: `5e1234567890` is a number in YAML, and the file is broken then.
- Never copy a description together with a file: two files with one `id` are one file for the CMS.
- Do not replace the contents of a file by hand. `hash` and `size` would be wrong, and browsers keep the old picture. Replace it in the admin, or add a new file with a new id.
- Fonts have data about their family and weights in the description, so upload them in the admin. See [theme.md](theme.md).
- To move or rename by hand, move both files together. References stay.

Do not touch `assets/.deleted/` and `assets/.versions/`: deleted files and earlier contents.

## Disks

Files can be outside the site folder. Disks are in `snaga.config.ts`, see [configuration.md](configuration.md):

```ts
disks: {
	media: { driver: 'local', title: 'Media', path: '../media' },
	cloud: { driver: 's3', title: 'Cloud', bucket: 'my-site', region: 'eu-central-1' },
},
```

Keys of S3 come only from the environment: `DISK_CLOUD_KEY` and `DISK_CLOUD_SECRET`. The disk `site` is always there. Descriptions lie on the same disk as the files, so files of an S3 container are not in Git, and you cannot edit them as local files.

## References

```yaml
cover:
  - asset: "5a1d0c7e94b2"
    alt: Only for this page
```

The field is in [fields.md](fields.md#assets). To find the id, look in the description of the file: `grep -rn '^id:' assets/images`. To see where a file is used: `grep -rn 5a1d0c7e94b2 content globals navigation templates sections`.

A reference to a missing id is left out on the site without an error. Publishing stops only when the field is required.

## Alternative text

The site takes the first one that is not empty:

1. `alt` in the field (when the whole field is inherited from the origin, the `alt` of the file in the language of the page goes first);
2. `alt.<locale>` of the file;
3. `alt.<origin>` of the file;
4. an empty text.

Write `alt` in the description of the file, for each language. Use `alt` in a field only when the picture means something else there.

## Show pictures

```ts
// +page.server.ts
const [cover] = await cms.findImages(entry, 'cover');
return { cover };
```

```svelte
{#if data.cover}
	<img {...data.cover} sizes="(min-width: 800px) 800px, 100vw" />
{/if}
```

`cms.findImages(entry, field)` returns a list, also with `max: 1`. Each has `src`, `srcset`, `width`, `height`, `alt` and, for a picture with a focus point, `style` (`object-position`). You add `sizes`, `loading` and `class`.

- The site gets WebP or AVIF in widths 480, 800, 1200, 1600 and the full size. They are made on the first request and kept in `data/images`.
- A picture is never enlarged. Originals of pictures have no public address.
- `field` can be a path: `billing.logo`, `slides.0.image`.

## Show other files

```ts
const files = await cms.findFiles(entry, 'brochure'); // [{ href, name, size }], size in bytes
```

## Public addresses

Addresses look like `/_assets/<id>/<version>/<file>`. Do not build them yourself, and do not write them into content: they change with the file. A file is public only while a **live** version refers to it. One that is only in the library, or only in a draft, answers 404 to visitors. So a file cannot be linked from code by its address: put it in a field or in a global set.
