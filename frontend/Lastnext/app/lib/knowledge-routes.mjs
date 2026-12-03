export const KNOWLEDGE_ROUTES = [
  { path: '/knowledge/', locale: 'en' },
  { path: '/knowledge/hotel-preventive-maintenance-plan/', locale: 'en' },
  { path: '/knowledge/hotel-work-order-workflow/', locale: 'en' },
  { path: '/knowledge/hotel-maintenance-kpis/', locale: 'en' },
  { path: '/th/knowledge/', locale: 'th' },
  { path: '/th/knowledge/วางแผนบำรุงรักษาโรงแรม/', locale: 'th' },
];
export const KNOWLEDGE_LANGUAGE_PAIRS = [
  { en: '/knowledge/', th: '/th/knowledge/' },
  { en: '/knowledge/hotel-preventive-maintenance-plan/', th: '/th/knowledge/วางแผนบำรุงรักษาโรงแรม/' },
];
export function getKnowledgeAlternates(path, siteUrl) {
  const pair = KNOWLEDGE_LANGUAGE_PAIRS.find(item => item.en === path || item.th === path);
  const url = pathname => new URL(pathname, siteUrl + '/').href;
  return { canonical: url(path), ...(pair ? { languages: { en: url(pair.en), th: url(pair.th) } } : {}) };
}
