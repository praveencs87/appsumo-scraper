import { Actor, log } from 'apify';
import { PlaywrightCrawler } from 'crawlee';

await Actor.init();

const input = await Actor.getInput() || {};
const { searchQueries = [], maxItems = 50, proxyConfig } = input;

// const proxyConfiguration = await Actor.createProxyConfiguration(proxyConfig);
const proxyConfiguration = undefined;

let itemCount = 0;

const crawler = new PlaywrightCrawler({
    proxyConfiguration,
    maxConcurrency: 5,
    requestHandlerTimeoutSecs: 120,
    headless: true,
    requestHandler: async ({ request, page, enqueueLinks, log }) => {
        log.info(`Processing ${request.url}...`);

        if (request.label === 'SEARCH_PAGE' || !request.label) {
            // Find and enqueue product links
            await page.waitForSelector('a[href^="/products/"]', { timeout: 10000 }).catch(() => log.warning('No products found on search page'));
            
            const links = await enqueueLinks({
                selector: 'a[href^="/products/"]',
                label: 'DETAIL_PAGE',
                strategy: 'all'
            });
            log.info(`Enqueued ${links.processedRequests.length} products from search page`);
        } else if (request.label === 'DETAIL_PAGE') {
            if (itemCount >= maxItems) return;
            
            await page.waitForLoadState('networkidle').catch(() => {});
            
            const data = await page.evaluate(() => {
                const titleEl = document.querySelector('h1');
                const title = titleEl ? titleEl.innerText.trim() : null;
                
                const subtitleEl = document.querySelector('h1 + p');
                const subtitle = subtitleEl ? subtitleEl.innerText.trim() : null;
                
                let price = null;
                const priceMatch = document.body.innerText.match(/\\$[0-9]+(\\.[0-9]{2})?/);
                if (priceMatch) {
                    price = priceMatch[0];
                }

                let reviews = null;
                const reviewMatch = document.body.innerText.match(/([0-9,]+) reviews?/i);
                if (reviewMatch) {
                    reviews = parseInt(reviewMatch[1].replace(/,/g, ''), 10);
                }
                
                const categories = Array.from(document.querySelectorAll('a[href*="/categories/"], a[href*="/marketing/"], a[href*="/sales-leads/"], a[href*="/media-design/"], a[href*="/operations/"], a[href*="/build-code/"]'))
                    .map(el => el.innerText.trim())
                    .filter(t => t.length > 0 && t.length < 30);

                return {
                    url: window.location.href,
                    title,
                    subtitle,
                    price,
                    reviews,
                    categories: [...new Set(categories)]
                };
            });
            
            if (data.title) {
                await Actor.pushData(data);
                itemCount++;
                log.info(`Extracted data for: ${data.title}`);
            }
        }
    },
    failedRequestHandler: ({ request, log }) => {
        log.error(`Request ${request.url} failed too many times.`);
    },
});

const initialRequests = [];

if (searchQueries && searchQueries.length > 0) {
    for (const query of searchQueries) {
        initialRequests.push({
            url: `https://appsumo.com/search/?query=${encodeURIComponent(query)}`,
            label: 'SEARCH_PAGE'
        });
    }
} else {
    // Default fallback if no search query provided
    initialRequests.push({
        url: 'https://appsumo.com/software/',
        label: 'SEARCH_PAGE'
    });
}

await crawler.run(initialRequests);
await Actor.exit();
