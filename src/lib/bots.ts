/**
 * Crawlers, page renderers of search engines and assistants, link previews, monitors and scripts. Many renderers
 * run a full browser (so they execute the page's code) and do not say "bot", hence the long list.
 */
const AUTOMATED =
  /bot\b|bot\/|crawl|spider|slurp|headless|preview|monitor|uptime|lighthouse|pagespeed|gtmetrix|pingdom|google-(inspectiontool|read-aloud|extended|safety|site-verification|structured-data|adwords)|googleother|feedfetcher|apis-google|mediapartners|storebot|adsbot|bingpreview|yeti\/|petal|yandex|baidu|sogou|bytespider|ccbot|chatgpt-user|oai-searchbot|gptbot|claude-user|claude-searchbot|anthropic|perplexity|cohere|amazonbot|applebot|duckassist|diffbot|semrush|ahrefs|mj12|dotbot|dataforseo|facebookexternalhit|meta-externalagent|whatsapp|telegram|discord|slack|skype|embedly|quora link|ia_archiver|archive\.org|scrapy|httpclient|go-http|okhttp|java\/|axios|curl|wget|python|node-fetch|undici|phantomjs|puppeteer|playwright|selenium|webdriver|electron/i;

export function looksAutomated(userAgent: string | null): boolean {
  return !userAgent || AUTOMATED.test(userAgent);
}
