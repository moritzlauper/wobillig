// Crawlers, monitoring and scripted browsers should not appear in the visitor statistics.
// The pattern also serves the server (api/categories.ts), which sees only the User-Agent header.
export const AUTOMATED_AGENT = /bot\b|bot\/|crawl|spider|slurp|scrap|headless|phantom|puppeteer|playwright|selenium|webdriver|lighthouse|pagespeed|gtmetrix|pingdom|uptime|monitor|preview|facebookexternalhit|bytespider|petalbot|python|curl|wget|httpclient|okhttp|axios|node-fetch|undici|go-http|java\//i;

export const isAutomatedAgent = (agent: string | undefined) => !agent || AUTOMATED_AGENT.test(agent);

type Probe = { navigator: Pick<Navigator, 'userAgent' | 'webdriver' | 'languages'>; outerWidth: number; outerHeight: number };

// webdriver is set by Puppeteer, Playwright and Selenium even when they fake the User-Agent;
// headless browsers often report no languages and no window size.
export function isAutomatedVisit(probe: Probe | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  if (!probe) return true;
  try {
    const { navigator } = probe;
    return navigator.webdriver === true || isAutomatedAgent(navigator.userAgent) || navigator.languages?.length === 0 || (probe.outerWidth === 0 && probe.outerHeight === 0);
  } catch { return false; }
}
