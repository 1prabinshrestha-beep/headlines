# Headlines — free automatic news

- `.github/workflows/news.yml` runs about **every 15 minutes** on GitHub Actions (free for public projects).
- `scripts/fetch-news.js` reads the trusted outlets in `feeds.json`. For each story it saves the headline, a short summary, a link back to the source, and that article's own photo.
- The results go to `docs/news.json`. `docs/s/<id>.html` is a share page with the story's thumbnail.
- `docs/` is published by **GitHub Pages**: the app is at `https://USERNAME.github.io/headlines/` and the news at `…/news.json`.

To add or remove an outlet, edit `feeds.json`. To fetch right away, open Actions → *Fetch news* → **Run workflow**.
