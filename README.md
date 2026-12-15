# bbrawar.github.io

Personal academic website of **Bhuvnesh Brawar**, PhD researcher at IIT Indore (ionosphere, GNSS/NavIC, space weather).
Live at <https://bbrawar.github.io/>.

Plain HTML, CSS and JavaScript: no build step and no dependencies. GitHub Pages serves the files as they are.

## Structure

| Path | What it is |
|------|------------|
| `index.html` | Home with the About section (bio, info, research highlights, recent publications, latest posts) |
| `research.html` | Research highlights: themes, first-author work, a short summary of every publication |
| `resume.html`, `publications.html`, `contact.html` | Main pages |
| `blog.html` | Blog index |
| `blogs/blog1.html` … `blogs/blog7.html` | Blog posts |
| `doi2bib.html`, `assets/js/doi2bib.js` | DOI → BibTeX tool (accepts `?doi=` in the URL) |
| `404.html` | Custom “page not found” page |
| `assets/css/style.css` | The only stylesheet (light and dark themes) |
| `assets/js/site.js` | Menu, theme toggle, publication filters, copy buttons, reading progress |
| `assets/img/` | Optimised images (WebP + JPEG) |
| `css/all.min.css`, `fonts/` | Font Awesome icons |
| `sitemap.xml`, `robots.txt`, `feed.xml` | SEO / RSS |
| `home.html`, `about.html`, `gnss.html`, `ionosphere.html`, … | Redirects from old URLs to their new pages |

## Analytics

Visitor statistics (visits, page views, countries, referrers) come from Cloudflare Web Analytics, which sets no cookies. The beacon script sits just before `</body>` on every page; copy it into any new page. View the stats in the Cloudflare dashboard under Analytics & Logs → Web Analytics.

## Links

Links to other websites and to documents (PDF, Word, PowerPoint, Excel), including your own CV, open in a new tab: give them `target="_blank" rel="noopener"`. Internal pages, `mailto:` and `tel:` links open normally, with no `target`.

## Adding a blog post

1. Copy an existing post, e.g. `blogs/blog6.html` → `blogs/blog7.html`.
2. Update the `<title>`, `meta description`, `canonical`, `og:*` tags and the JSON-LD block in `<head>`.
3. Replace the article content and the cover image (save a 1200×630 `.jpg` and `.webp` in `assets/img/`).
4. Add a card for it to `blog.html` (and optionally to “From the blog” on `index.html`).
5. Add its URL to `sitemap.xml` and an `<item>` to `feed.xml`.

## Adding a publication

Copy one `<li class="card pub" …>` block in `publications.html`, put it under the right year, and set
`data-type` to `journal`, `book` or `conference` so the filter buttons pick it up. Also add it to
the JSON-LD `ItemList` at the top of the page. Add a summary card for it under the matching theme in `research.html`.
