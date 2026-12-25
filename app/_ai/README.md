# Analyze with AI, put aside

Next does not serve folders that start with an underscore, so neither the page nor its API is reachable.

To bring it back: move `page.jsx` to `app/ai/`, `api/` to `app/api/ai/` and `openai.js` to `app/lib/`, run `npm install openai react-icons`, and remove the `/ai` redirect in `next.config.mjs`. The page still uses the old site's `PageWrapper` and styles, which are in git before December 24, 2026.
