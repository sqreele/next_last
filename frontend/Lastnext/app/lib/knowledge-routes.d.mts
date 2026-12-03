export const KNOWLEDGE_ROUTES: ReadonlyArray<{path: string; locale: 'en' | 'th'}>;
export const KNOWLEDGE_LANGUAGE_PAIRS: ReadonlyArray<{en: string; th: string}>;
export function getKnowledgeAlternates(path: string, siteUrl: string): {canonical: string; languages?: Record<string, string>};
