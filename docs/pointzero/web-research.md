# PointZero web research — setting up SearXNG

PointZero's web research is **off by default** and turned on per sprint. When it
is on, the PointZero server (never the browser) sends search queries to a
SearXNG instance you run, reads the results, and turns them into evidence
drafts that cite their sources. Nothing counts toward a verdict until you
confirm it.

> **Privacy notice.** Web research sends your search queries to the search
> engines your SearXNG instance uses. Your sprint content is not sent unless it
> appears in a query.

When a search result has no date, PointZero reads that page once to look for
its publication date: public http(s) pages only, on standard ports, 5 seconds
and the first 512 KB at most, no redirects to other sites, nothing executed.

## 1. Run SearXNG

```powershell
docker run -d --name searxng -p 8888:8080 searxng/searxng
```

PointZero's default address is `http://127.0.0.1:8888`. To use another, change
it in PointZero's research settings, or start the server with `SEARXNG_URL` set
(first run only; after that the saved setting wins).

## 2. Enable JSON output (required)

SearXNG only serves HTML until JSON is enabled. Without this, every request
from PointZero gets **403** and PointZero shows: *"JSON output is disabled on
your SearXNG instance. Add `json` to `search.formats`."*

In the instance's `settings.yml` (in the container: `/etc/searxng/settings.yml`):

```yaml
search:
  formats:
    - html
    - json
```

Restart the container afterwards.

## 3. Keep the limiter from blocking PointZero

If `server.limiter: true` is set (it also needs Valkey), SearXNG may throttle
PointZero, and PointZero shows: *"Your search service is rate limiting
PointZero. Allow-list this host or disable the limiter."* For a private
instance, either turn the limiter off:

```yaml
server:
  limiter: false
```

or keep it and allow-list the machine PointZero runs on, in `limiter.toml`:

```toml
[botdetection.ip_lists]
pass_ip = ["127.0.0.1", "::1"]
```

## 4. Choose engines that answer

Search engines block automated traffic, and SearXNG reports which ones failed.
PointZero lists failed engines in its health check and on every research run.

Measured on 2026-12-01 against a default `searxng/searxng` container:

| Engine | Results | Dates |
|---|---|---|
| bing | yes | none (PointZero reads the page) |
| yandex | yes | none (PointZero reads the page) |
| semantic scholar | yes | yes |
| arxiv | yes | yes |
| google | no results, no error | — |
| duckduckgo, startpage | blocked (CAPTCHA) | — |
| brave | suspended (too many requests) | — |
| qwant, mojeek, reddit, karmasearch | access denied | — |

Engines change from week to week. To pin PointZero to engines that work, set
them in PointZero's research settings (`engines`), for example
`["bing", "yandex", "semantic scholar", "arxiv"]`. Empty means the instance's
defaults.

## 5. Time ranges

PointZero asks for results from the last year by default. SearXNG's
`time_range` is a filter that only some engines support; on the instance above
it removed every result. When a ranged search comes back empty with no engine
errors, PointZero repeats it without the range, says so on the run, and checks
each result's date itself. Freshness is always decided by PointZero:

| Freshness | Published | Counts toward BUILD once confirmed |
|---|---|---|
| fresh | within 24 months | yes |
| aging | 24–60 months ago | yes |
| stale | more than 60 months ago | only with a written override reason |
| undated | no date found | only with a written override reason |

The thresholds are in PointZero's research settings, and can be set per sprint.

## 6. Checking it works

PointZero's research settings have a **Test connection** button (API: `POST
/api/research/test`). It reports whether the service is reachable, whether JSON
is on, whether the limiter is blocking, which engines failed, and the last
successful query. The same check runs when the server starts and before every
research run; a run with an unhealthy service stops with that message and
leaves the sprint as it was.
