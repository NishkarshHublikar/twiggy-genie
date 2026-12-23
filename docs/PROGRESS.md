# Daily progress

## 2026-12-23 · Day 01

- Imported the supplied restaurant, dish and intent JSON files with their original IDs.
- Added a typed, read-only catalogue API and shared filtering.
- Built a responsive React catalogue with city and cuisine filters, search and restaurant menus.
- Added catalogue tests, local setup instructions and the milestone roadmap.
- Verified with `npm test` and `npm run build`.

### Next

Day 02 covers accounts and profiles.

## 2026-12-24 · Day 02

- Added a food profile page with delivery address, city, diet, allergens and default budget.
- Saved preferences in browser storage and restored the selected city on return.
- Added form validation and tests for saved preferences.
- Verified with `npm test` and `npm run build`.

### Remaining

Account creation, login, server-side profile persistence and the evaluation token endpoint are still pending. Browser preferences are local to the current browser.

### Day 02 extension

- Added commerce search by cuisine, price, rating, vegetarian options and maximum ETA.
- Calculated ETA from preparation time and distance. Without a delivery coordinate, the estimate uses the restaurant city's approximate centre.
- Added price, ETA and vegetarian filters to the catalogue UI.
- Added a timestamp-based order status simulator with tests. Order creation is still pending.
- Replanned the remaining work through Day 05 in [ROADMAP.md](ROADMAP.md).
- Verified all 10 tests and the production build.
