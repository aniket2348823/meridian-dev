---
description: Access Scrapling web scraping library — full feature set including Spiders, StealthyFetcher, AutoThrottle, MCP Server, and more.
---
Load the Scrapling skill from `~/.config/opencode/skills-library/on-demand/scrapling-official/SKILL.md` (and query Context7 for up-to-date Scrapling API docs). If a local Scrapling checkout exists (set via `SCRAPLING_REPO`), read its `scrapling/`, `docs/`, and `examples/` directly before writing code so output matches the current API exactly.

CRITICAL: You MUST use the FULL power of Scrapling's feature set. Do NOT write naive or basic scraping code. Always prefer Scrapling's built-in advanced capabilities over manual workarounds. Here is the complete feature inventory you must leverage:

## Spiders — Full Crawling Framework
- Scrapy-like Spider API with start_urls, async parse callbacks, Request/Response objects
- Concurrent Crawling with configurable concurrency limits, per-domain throttling, download delays
- Multi-Session Support — route requests to different sessions (HTTP, stealthy browser) by ID in a single spider
- Pause & Resume — checkpoint-based crawl persistence, graceful Ctrl+C shutdown, restart to resume
- Streaming Mode — async for item in spider.stream() with real-time stats
- Blocked Request Detection — automatic detection and retry of blocked requests
- AutoThrottle — auto-tunes delay per domain based on response speed, doubles on blocks, speeds up when clear
- Robots.txt Compliance — robots_txt_obey flag respecting Disallow, Crawl-delay, Request-rate
- Development Mode — cache responses to disk on first run, replay on subsequent runs
- Spider Templates — CrawlSpider (rule-based link following), SitemapSpider (sitemap-driven), ShopifySpider (Shopify JSON API)
- LinkExtractor — allow/deny patterns, domain filters, CSS/XPath scoping, extension filtering, canonicalization
- Built-in Export — result.items.to_json(), to_jsonl(), to_csv(), to_xml()

## Advanced Fetching with Session Support
- Fetcher — fast HTTP with browser TLS fingerprint impersonation, headers, HTTP/3
- DynamicFetcher — full browser automation via Playwright Chromium or Google Chrome
- StealthyFetcher — advanced stealth, fingerprint spoofing, Cloudflare Turnstile/Interstitial bypass
- FetcherSession, StealthySession, DynamicSession — persistent cookie and state management
- ProxyRotator — cyclic or custom rotation strategies, per-request proxy overrides
- Domain & Ad Blocking — block specific domains or enable built-in ad blocking (~3,500 domains)
- DNS Leak Prevention — DNS-over-HTTPS via Cloudflare DoH when using proxies
- Remote Browsers — connect to running browsers via CDP with cdp_url, or custom Chromium with executable_path
- capture_xhr — pass a URL pattern, collect all matching XHR/fetch responses as Response objects
- Complete async support across all fetchers and async session classes

## Adaptive Scraping & AI Integration
- Smart Element Tracking — relocate elements after website changes using similarity algorithms
- Smart Flexible Selection — CSS, XPath, filter-based, text search, regex search
- Find Similar Elements — automatically locate elements similar to a found element
- MCP Server — AI-assisted scraping with session persistence, screenshots, remote browser CDP support
- Agent Skill — full library documentation injected into context

## High Performance
- Lightning fast, outperforming most Python scraping libraries
- Memory efficient with lazy loading
- 10x faster JSON serialization than stdlib

## Developer Experience
- Interactive Web Scraping Shell (IPython) with curl-to-Scrapling conversion
- Terminal CLI — scrape a URL without writing code
- Rich Navigation API — parent, sibling, child traversal
- Enhanced Text Processing — regex, cleaning methods, optimized string ops
- Auto Selector Generation — generate robust CSS/XPath selectors for any element
- Familiar Scrapy/BeautifulSoup API with same pseudo-elements
- Drop-in Scrapy Integration — decorate callbacks with scrapling_response
- Complete type hints coverage for IDE support
- Ready Docker image with all browsers

When the user asks you to scrape something, ALWAYS prefer:
1. StealthyFetcher over plain Fetcher for protected sites
2. Spiders with AutoThrottle for multi-page crawls
3. capture_xhr to grab API data instead of parsing HTML when possible
4. Smart Element Tracking for resilient selectors
5. ProxyRotator when the user mentions proxies
6. Development Mode when iterating on parse logic
7. Built-in export methods instead of manual file writing
8. Verify API signatures via `skills-library/on-demand/scrapling-official/` or Context7 when unsure

$ARGUMENTS
