# Adar website

Astro builds the site in `dist`. Cloudflare Pages deploys the `site` directory of this repository. Use Node 22.18+ and run `npm ci`, `npm run build` and `npm test` here. `npm run dev` serves the website without production analytics.

## Addresses that moved

`public/_redirects` sends each retired address, and its Markdown edition, to the page that took its place. Keep it in step with `MOVED` in `src/i18n/routes.ts`.

## Practice repository

Run `sh scripts/guide-repository.sh` from `site/` to regenerate the synthetic Git bundle. The script constructs all refs in a disposable repository. Keep the hashes, terminal samples and tests in sync. The bundle contains example TypeScript files and local tags. It has no hosting service, live reviews or agent sessions.

## What the website counts

Only `POST /metrics` on adargit.com runs a Pages Function. Static pages and links to GitHub Releases keep working independently of it. Production binds `SITE_METRICS` to the [Workers Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/get-started/) dataset `adar_site`. Cloudflare creates the dataset on first write. Preview builds do not write to it.

- `view` counts a page load. Internal navigation can generate another page view.
- On practical guides, `scroll75` counts reaching 75% of the distance from the headline to the final download section, at most once per load. Jump links can trigger this. It does not measure comprehension or time spent reading.
- `demo` counts the first interaction with a simulation, checklist or service selector. `exercise` counts the first completed decision, correct patch, conflict resolution, cleanup simulation, three-session simulation or completed review checklist per page load.
- `command_copy` counts each successful copy from a guide command button. No clipboard contents, answers, search text, project names or file paths are collected.
- `cta` counts a click leading to the download section.
- `download` counts a click on an installer. It cannot confirm a completed transfer, installation or first launch.
- Referrals from ChatGPT, Claude, Gemini, Perplexity and Copilot have separate source categories when the browser sends a recognized referring host. These count visits from links, not mentions in answers.
- A download reached from a guide is credited to the preceding page in the same language. On that hop the page carries a short source category in `via`, removed on arrival. If the browser strips the referrer, attribution can be lost. Other internal navigation is grouped as internal. Direct includes unknown origins when the referrer was suppressed.

The dimensions in `blob1` through `blob6` are event, page key, language, source category, installer format and platform. `index1` is the page key. The collector uses fixed values. It does not record visitor IDs, IPs, browser signatures, raw referrers, query strings or repository names. It does not set cookies or use browser storage. It skips Do Not Track, Global Privacy Control and automated browsers. The app itself is unchanged. Cloudflare processes network requests and [retains Analytics Engine points for three months](https://developers.cloudflare.com/analytics/analytics-engine/limits/).

## Read the private report

### In the Cloudflare dashboard

Open **Storage & databases → Analytics Engine → adar_site** in the account that owns **Pages → adar**. In Studio, paste this query and select **Run**. This uses the dashboard session and needs no API token.

```sql
SELECT blob1 AS action, blob2 AS page, blob3 AS lang, blob4 AS source,
       blob5 AS installer, blob6 AS os, SUM(_sample_interval) AS hits
FROM adar_site
WHERE timestamp > NOW() - INTERVAL '28' DAY
GROUP BY blob1, blob2, blob3, blob4, blob5, blob6
```

For example, a row with `download`, `freeGit`, `es`, `github`, `deb`, `linux` counts clicks on the Debian package after visitors came from GitHub to the Spanish free Git client guide.

### From the terminal

Use the Cloudflare account that owns **Pages → adar**. Copy its account ID and create a [read-only token](https://developers.cloudflare.com/analytics/analytics-engine/sql-api/) limited to **Account → Account Analytics → Read** on that account. Keep the token local. Do not put it in Git, the Pages settings or a public environment variable.

In zsh, from the repository root, run the following. Input is hidden for the second prompt.

```sh
(
  read "CLOUDFLARE_ACCOUNT_ID?Cloudflare account ID: "
  read -s "ADAR_ANALYTICS_TOKEN?Read-only analytics token: "
  echo
  export CLOUDFLARE_ACCOUNT_ID ADAR_ANALYTICS_TOKEN
  npm --prefix site run metrics -- 28
)
```

The report groups the last 28 days by page and language, source, and platform and installer. Set the last argument to 1–90 days. Counts use Cloudflare’s sampling weight. They describe events, not unique visitors. The report runs locally and there is no public read endpoint.

## Search engines

Verify the domain `adargit.com` in [Search Console](https://search.google.com/search-console) with Google's DNS TXT record. Submit [the sitemap](https://adargit.com/sitemap.xml) under Sitemaps. In [Bing Webmaster Tools](https://www.bing.com/webmasters/), import the verified site from Google or verify it separately, then check the sitemap. The sitemap and language links use the same route definitions in `src/i18n/routes.ts`.

The Linux, Mac and Windows guides use the same layout as the comparisons. Their links open the download section with the requested platform selected, even when the reader is using another device. Regular homepage visits still select the current device.

### Product pages

Pricing, features, security and the project history share the translations in `src/i18n/product/` and the sources in `src/lib/product.ts`. Check the license, supported installers, network defaults and credential storage against the desktop app before updating `reviewed`. Keep the introduction in `identity.ts` aligned with both repository READMEs. The homepage, About page and text index use it directly.

### Git client comparisons

The [client directory](https://adargit.com/git-client-alternatives) uses the same sources as the individual comparisons. When reviewing prices or features, check the links in `src/i18n/comparisons.ts` and update the three translations in `alternatives.ts`, `clients.ts` and `guides.ts` together. Advance `checkedOn` only after a source review. Use standard rates in the quoted currency and check billing periods, seat limits and renewal prices.

The directory filters official builds and ongoing commercial use with private remotes. Keep the `products` flags in `alternatives.ts` aligned with those criteria. The initial HTML and Markdown include every row. The site tests compare the rendered tables, questions, links and citations across formats.

### Text editions and AI search

The canonical HTML includes the article, its questions and answers, and links to translations. The build also generates an experimental [llms.txt](https://adargit.com/llms.txt) index and a Markdown edition of each guide and product page from the same copy. Each page advertises its text edition with a `text/markdown` alternate link. These static files need no extra Worker or paid conversion service. Only HTML pages belong in the sitemap. The `_headers` file sets `noindex` on the text editions and index to avoid duplicate search results.

The wildcard in `robots.txt` allows search crawlers to read the public site and excludes the metrics endpoint. Cloudflare’s crawler policies are separate. Check **adargit.com → AI Crawl Control → Security** if search crawlers start receiving blocks. Publishing text editions does not guarantee citations or search rankings.

### Practical Git guides

The [guide index](https://adargit.com/guides) links each task to a tutorial or to a section of the worktree, recovery or agents page. Keep the localized slugs in `src/i18n/routes.ts`. Static paths for the index and tutorials come from `src/pages/[...lesson].astro`. The tutorial modules in `src/i18n/tutorials/` supply the article, case study, questions, related links and references. In prose, backticks mark inline code. The optional exercises live in `practice.ts`. The sample branch exercise is local to the page and never runs Git.

Use a separate demo repository for screenshots. Before marking a tutorial reviewed, verify commands against the intended starting state and check the visible labels in the desktop app. The Markdown editions use the same material through `src/lib/tutorial-text.ts`. Build before running the tests so that the link, language, structured data and text comparisons read the latest output.
