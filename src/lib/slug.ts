/** Address part for a title. Latin letters lose their accents, other alphabets are kept. */
export function slugify(title: string): string {
	return title
		.normalize('NFKD')
		.replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
		.normalize('NFC')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\p{M}]+/gu, '-')
		.replace(/^-|-$/g, '');
}
