<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Deleting a feature

A deleted feature leaves its card, route branch, imports, helpers, data
functions, API route, settings keys, table, env vars and packages behind,
because nothing breaks when it does. That is how screens end up reachable by
URL but not the menu, and how a file goes unused for months. When you remove a
feature, remove the whole trail:

- [ ] its nav entry
- [ ] its component and its folder
- [ ] its `lib/db` functions
- [ ] its API route
- [ ] its settings keys (via the archive step, never a bare delete of live data)
- [ ] its table — only if it is empty; otherwise ask first
- [ ] its env vars
- [ ] its packages

Then run `npm run knip` (and `npm run knip:all` for unused exports). The CI
`knip` step fails the build on an unused file, dependency or undeclared import,
so the next orphan is caught automatically. Before deleting anything, grep the
whole repo for it (`grep -rn`) and keep it if anything else — including the
Mowing and Finance code, which stays untouched — still uses it.
