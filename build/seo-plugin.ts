import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { cities, cityFromPath, type City } from '../src/cities';
import type { Dataset } from '../src/data';
import { htmlLang, localeFromPath, locales, translate, type Locale } from '../src/i18n';
import { cityContent, cityIds, cityPath, guideContent, guidePath, guideTypes, guideDataset, localPath, seoHead, siteOrigin } from '../src/seo';
import { legalPages } from './legal-pages';
import { legalLinks } from '../src/legal-links';
import { AUTOMATED_AGENT } from '../src/automation';

const root = fileURLToPath(new URL('../', import.meta.url));
// Skip the async counter on payment returns: it can run before main.ts scrubs the secret.
const analyticsTag = '<script>if(new URLSearchParams(location.search).has("payment_intent_client_secret"))window.goatcounter={no_onload:true};</script><script data-goatcounter="https://wobillig.goatcounter.com/count" async src="https://gc.zgo.at/count.js"></script>';
// Static guides do not load src/main.ts, so initialise Analytics directly, with the same check for scripted browsers as isAutomatedVisit.
const automatedVisit = `navigator.webdriver||/${AUTOMATED_AGENT.source}/i.test(navigator.userAgent||'')||(navigator.languages&&navigator.languages.length===0)||(outerWidth===0&&outerHeight===0)`;
const guideAnalyticsTag = `<script>if(!(${automatedVisit})){window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments)};var s=document.createElement('script');s.defer=true;s.src='/_vercel/insights/script.js';document.head.appendChild(s)}</script>`;
const themeControl = (locale: Locale = 'de') => {
  const tr = (text: string) => translate(locale, text);
  return `<label class="theme-control" hidden>${tr('Design')} <select id="theme-select" aria-label="${tr('Farbschema')}"><option value="system">System</option><option value="light">${tr('Hell')}</option><option value="dark">${tr('Dunkel')}</option></select></label>`;
};
// A small menu with the games that live on wobillig.ch. «wo isch züri?» runs as its own Vercel project on a subdomain.
const gamesMenu = (locale: Locale, base: string) => `<details class="games-menu"><summary>${translate(locale, 'Spiele')}</summary><ul>`
  + `<li><a href="https://woischzueri.wobillig.ch">wo isch züri?</a></li>`
  + `<li><a href="${localPath('/plaettli', base)}">Plättli</a></li>`
  + `<li><a href="${localPath('/canapesimulator', base)}">Canapé-Simulator</a></li></ul></details>`;
// Every map page in every language; the German Zürich page is the root.
const appPaths = cityIds.flatMap(city => locales.map(locale => cityPath(city, locale)));
const guidePages = cityIds.flatMap(city => guideTypes.flatMap(type => locales.map(locale => ({ city, type, locale, path: guidePath(city, type, locale) }))));
export function seoPlugin(): Plugin {
  let base = '/';
  const themeHead = () => `<style>${readFileSync(`${root}src/theme.css`, 'utf8')}</style><script src="${localPath('/theme.js', base)}"></script>`;
  const origin = (process.env.SITE_URL || siteOrigin).replace(/\/$/, '');
  if (!/^https:\/\/[^/]+$/.test(origin)) throw new Error('SITE_URL must be an HTTPS origin without a path.');
  const dataset = (city: City, category = 'coffee'): Dataset => JSON.parse(readFileSync(`${root}public/data/${cities[city].data}${category}.json`, 'utf8'));
  const guides = () => guidePages.map(({ city, type, locale, path }) => {
    const css = readFileSync(`${root}src/seo.css`, 'utf8');
    return {
      path,
      html: `<!doctype html><html lang="${htmlLang[locale]}"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><meta name="theme-color" content="#ffffff" />${themeHead()}${seoHead(city, origin, type, locale)}<link rel="icon" href="${localPath('/favicon.svg', base)}" type="image/svg+xml" /><style>${css}</style>${analyticsTag}${guideAnalyticsTag}</head><body>${guideContent(city, type, dataset(city, guideDataset(type)), base, locale).replace('<header class="guide-header">', `<header class="guide-header">${themeControl(locale)}`)}<footer class="site-legal-footer">${legalLinks(locale, base)}</footer></body></html>`,
    };
  });
  return {
    name: 'wobillig-static-seo',
    configResolved(config) { base = config.base; },
    transformIndexHtml: {
      order: 'pre',
      handler(html, context) {
        const page = '/' + relative(root, context.filename).replaceAll('\\', '/').replace(/index\.html$/, '');
        const city = cityFromPath(page), locale = localeFromPath(page);
        const other: Locale = locale === 'de' ? 'en' : 'de';
        const languageLink = `<a class="language-switch" data-locale="${other}" href="${localPath(cityPath(city, other), base)}" hreflang="${htmlLang[other]}" lang="${htmlLang[other]}">${other === 'en' ? 'English' : 'Deutsch'}</a>`;
        // The pingpong page is the Zürich map opened at its pingpong category, with its own title and description.
        const pingpong = page === '/pingpong/';
        const heading = pingpong ? 'Pingpong in Zürich' : translate(locale, 'Kaffeepreise {city}', { city: translate(locale, cities[city].name) });
        const appHead = `${themeHead()}<script src="${localPath('/map-navigation.js', base)}"></script>`;
        return html.replace('<!-- SEO_HEAD -->', `${appHead}${seoHead(city, origin, undefined, locale)}${analyticsTag}`)
          .replace('<!-- APP_HEAD -->', `${appHead}${analyticsTag}`)
          .replace('<!-- SEO_HEADING -->', `<header class="seo-map-header"><h1 id="map-title">${heading}</h1>${pingpong ? '' : languageLink}${gamesMenu(locale, base)}${themeControl(locale)}</header>`)
          .replace('<!-- SEO_CONTENT -->', cityContent(city, dataset(city), base, locale, dataset(city, 'bars'), dataset(city, 'pizza')) + `<footer class="site-legal-footer">${legalLinks(locale, base)}</footer>`);
      },
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url || '/', 'http://localhost').pathname.replace(/\/$/, '');
        const legal = legalPages(base, origin).find(page => localPath(page.path, base) === path || localPath(`${page.path}/index.html`, base) === path);
        if (legal) {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(legal.html);
          return;
        }
        const legacyGeneva = ['/genf', '/en/genf', '/de/genf'].find(alias =>
          [alias, `${alias}/index.html`].some(source => localPath(source, base) === path));
        if (legacyGeneva || ['/lausanne', '/geneve'].some(alias => localPath(alias, base) === path)) {
          const target = legacyGeneva ? cityPath('geneva', legacyGeneva.startsWith('/de/') ? 'de' : 'en') : cityPath(cityFromPath(path, base), 'en');
          res.writeHead(legacyGeneva ? 308 : 302, { Location: localPath(target, base) + new URL(req.url || '/', 'http://localhost').search });
          res.end();
          return;
        }
        if ([...appPaths, '/pingpong'].some(page => page !== '/' && localPath(page, base) === path)) {
          req.url = req.url!.replace(/^[^?]*/, `${path}/index.html`);
          return next();
        }
        if (!guidePages.some(page => localPath(page.path, base) === path)) return next();
        const guide = guides().find(page => localPath(page.path, base) === path);
        if (!guide) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(guide.html);
      });
    },
    configurePreviewServer(server) {
      // Vite's SPA fallback does not apply Vercel rewrites. Mirror the declared
      // clean routes so local preview tests the actual built city/guide HTML.
      server.middlewares.use((req, res, next) => {
        const path = new URL(req.url || '/', 'http://localhost').pathname.replace(/\/$/, '');
        const legacyGeneva = ['/genf', '/en/genf', '/de/genf'].find(alias =>
          [alias, `${alias}/index.html`].some(source => localPath(source, base) === path));
        if (legacyGeneva || ['/lausanne', '/geneve'].some(alias => localPath(alias, base) === path)) {
          const target = legacyGeneva ? cityPath('geneva', legacyGeneva.startsWith('/de/') ? 'de' : 'en') : cityPath(cityFromPath(path, base), 'en');
          res.writeHead(legacyGeneva ? 308 : 302, { Location: localPath(target, base) + new URL(req.url || '/', 'http://localhost').search });
          res.end();
          return;
        }
        const routes = [...appPaths, '/pingpong', ...guidePages.map(page => page.path), ...legalPages(base, origin).map(page => page.path)];
        const route = routes.find(route => route !== '/' && localPath(route, base) === path);
        if (!route) return next();
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.end(readFileSync(resolve(server.config.root, server.config.build.outDir, `${route.slice(1)}/index.html`)));
      });
    },
    generateBundle() {
      for (const page of legalPages(base, origin)) this.emitFile({ type: 'asset', fileName: `${page.path.slice(1)}/index.html`, source: page.html });
      for (const page of guides()) this.emitFile({ type: 'asset', fileName: `${page.path.slice(1)}/index.html`, source: page.html });
      const paths = [...appPaths, '/pingpong', ...guidePages.map(page => page.path)];
      // No invented lastmod: content and code can change independently of the data timestamp.
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${paths.map(path => `<url><loc>${origin}${path}</loc></url>`).join('')}</urlset>\n` });
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: `User-agent: *\nAllow: /\n\nSitemap: ${origin}/sitemap.xml\n` });
    },
  };
}
