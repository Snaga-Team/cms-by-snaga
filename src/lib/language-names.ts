const names = new Intl.DisplayNames('en', { type: 'language' });
const strict = new Intl.DisplayNames('en', { type: 'language', fallback: 'none' });

/** The English name of the language of a locale, or the code when the language has no name. */
export const languageName = (locale: string) => names.of(locale) ?? locale;

/** Undefined for a code that no language has. */
export const knownLanguageName = (locale: string) => strict.of(locale);
