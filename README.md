# WorldCuisine

https://worldcuisine.onrender.com/index.html

## Run the site
Начните с [инструкции для Windows и Mac](START-HERE.md).

Open the extracted `worldcuisine-auth` folder in VS Code and follow the [FastAPI and PostgreSQL setup](backend/README.md#run-locally).
Open [WorldCuisine](http://127.0.0.1:8000/index.html) in your browser. Start FastAPI from the terminal so the account forms can reach its API.

Open **Profile** to register with a username, email, and password. After seeing the confirmation, log in and edit your profile if needed.
Account and profile edits are stored in PostgreSQL. The browser stores the JWT for the current tab session.
Watchlists, favorites, tried dishes, reviews and ratings are stored in PostgreSQL and reloaded after signing in. Recipe visits and Culinary Passport stamps are stored in PostgreSQL as well.

## Final structure
```
index.html  country.html  explore.html  recipe.html  watchlist.html  reviews.html  profile.html
css/  style.css (design system + shared components) · home · country · explore · recipe · user
js/   main.js     nav + footer (every page)
      utils.js    shared helpers: esc, links, flagImg, photoBox, dishCard, errorBlock, createStarRating
      api.js      TheMealDB + Wikipedia
      storage.js  legacy browser data reader and avatar list
      personal.js protected API requests and in-memory state for account data
      legacy.js   one-time transfer of browser data through Profile
      auth.js     account API and current JWT session
      data.js     list of countries (id, iso3, iso2, name, area, wiki)
      map.js      SVG world map           home.js     homepage
      country.js  country page            explore.js  recipe discovery
      recipe.js   recipe details          watchlist.js · reviews.js · profile.js
data/world.geo.json   free GeoJSON used by the map
```

## Page flow and URLs
Home map -> `country.html?c=italy` -> `explore.html?area=Italian` -> `recipe.html?id=52772` -> `reviews.html?id=52772`
explore.html also accepts `?q=pasta&area=Italian&category=Dessert`.
Build links with the helpers in utils.js: `recipeUrl(id)`, `countryUrl(country)`, `exploreCountryUrl(country)`.

## Shared page skeleton
Every page has `<body data-page="...">`, `<header id="site-header">`, `<footer id="site-footer">` and
`<script type="module" src="js/main.js">` (draws nav + footer; country and recipe pages keep "Explore" highlighted).

## js/api.js (TheMealDB + Wikipedia)
```js
import { searchMeals, getMealsByCountry, getMealsByCategory,
         getMealById, getRandomMeal, getRandomMeals, getAreas, getCategories } from "./api.js";
```
| Function | Returns |
|---|---|
| `searchMeals("pasta")` | array of full meals |
| `getMealsByCountry("Italian")` | array of short meals (id, name, image) |
| `getMealsByCategory("Dessert")` | array of short meals |
| `getMealById("52772")` | full meal or `null` |
| `getRandomMeal()` / `getRandomMeals(8)` | full meal / array |
| `getAreas()` / `getCategories()` | array of strings |

Meal object: `{ id, name, image, area, category, tags, instructions, youtube, source, ingredients: [{name, measure}] }`.
Missing values are `null` (never invented). Short meals have `area`, `category` etc. = `null` — call `getMealById(id)` for details.
All functions throw on network errors: use `try/catch`. TheMealDB uses "Italian", not "Italy".

## Account data

The site calls the authenticated `/users/{user_id}/collections/{kind}`, `/reviews`, and `/ratings` endpoints through `js/personal.js`. The profile reads account counters, activity and the Culinary Passport from FastAPI. The browser keeps the current page state in memory. New TheMealDB dishes are registered in PostgreSQL using `PUT /catalog/mealdb/{meal_id}` before a personal record references them.

PostgreSQL stores collection entries in `collection_entries`, reviews in `reviews`, and ratings in `ratings`. All three link to `users` and `dishes`. Each account has at most one review and one rating per dish. Deleting a review keeps its rating.

When old browser data is detected, **Profile → Import browser data** transfers it to the signed-in account without overwriting existing reviews or ratings. A failed entry remains available to retry.

## js/utils.js
`esc`, `safeUrl`, `formatDate`, `starsText`, `shortText`, `recipeUrl`, `countryUrl`, `exploreCountryUrl`, `flagImg`, `photoBox`, `dishCard`,
`errorBlock(container, message, retryFn)`, `loadingBlock()`, `createStarRating({ value, onChange })`.
Always use `esc()` before putting API text into innerHTML.

Data: TheMealDB (free key "1"), Wikipedia REST API, flagcdn.com.

## Production deployment with Docker Compose

The repository includes a production-oriented `Dockerfile` and `compose.yaml` (PostgreSQL 16 + FastAPI-served frontend). From the project root:

1. Copy `.env.production.example` to `.env`.
2. Generate secrets, for example:
   ```bash
   python -c "import secrets; print('POSTGRES_PASSWORD=' + secrets.token_hex(32)); print('JWT_SECRET_KEY=' + secrets.token_urlsafe(48))"
   ```
   Put each generated value on its matching line in `.env`. The database password is hex-encoded so it is safe inside the PostgreSQL URL.
3. Start the stack: `docker compose up --build -d`.
4. Check `http://localhost:8000/ready` (should report `ready`) and open `http://localhost:8000/index.html`.
5. View logs with `docker compose logs -f web`; stop with `docker compose down`. Persistent PostgreSQL data is kept in the `worldcuisine_pgdata` volume. `docker compose down -v` deletes that data.

The container runs Alembic migrations before starting the API and runs as an unprivileged user. In production, terminate HTTPS at a reverse proxy/load balancer, restrict inbound access to the application port, back up the PostgreSQL volume, and keep `.env` out of version control. `/health` is a liveness probe; `/ready` also checks PostgreSQL. Interactive API docs are disabled when `APP_ENV=production`.

For split-origin hosting, set `CORS_ORIGINS` to a comma-separated list of exact trusted frontend origins. The default deployment serves frontend and API from one origin and does not enable permissive CORS.

## Verification

From `backend/`, install `requirements.txt`, configure `DATABASE_URL` and `JWT_SECRET_KEY`, then run `alembic upgrade head`, `python -m app.check_setup`, and `pytest`. The integration suite deliberately requires a separate disposable PostgreSQL database via `TEST_DATABASE_URL`; it skips rather than modifying your normal database when that variable is absent. Never point `TEST_DATABASE_URL` at production data.

## Deploy online (Render)

1. Push this folder to a GitHub repository (`.env` is git-ignored).
2. In Render choose **New → Blueprint** and select the repository. `render.yaml` creates a managed PostgreSQL database and a Docker web service.
3. Render injects `DATABASE_URL` from the database, generates `JWT_SECRET_KEY`, and sets `APP_ENV=production`. The container runs `alembic upgrade head` on every start and listens on Render's `$PORT`.
4. When the deploy is healthy (`/ready` returns `{"status":"ready"}`), open `https://<your-service>.onrender.com/index.html`, register, log in, add a dish to the watchlist, then redeploy and confirm it is still there.
5. Frontend and API share one origin, so `CORS_ORIGINS` stays empty.

Live URL: _add it here after deploying_

## Debugging and AI-assisted development

AI tools were used as assistants; every change was read, run, and tested before it was kept.

- **Used for:** drafting the Dockerfile/compose/Render config, reviewing authorization rules, suggesting test cases, and explaining error messages.
- **Checked by hand:** `alembic upgrade head`, `python -m app.check_setup`, `pytest` against a disposable `TEST_DATABASE_URL`, and the browser flow (register → login → protected actions → logout → login again).
- **Bugs found and fixed:**
  - The Docker healthcheck and README called `/ready`, which did not exist. It was added and checks PostgreSQL.
  - `POST /users` let anyone create accounts without credentials. It was removed; `/auth/register` is the only way to register.
  - The container ignored the `$PORT` that hosting platforms assign. The start command now uses it.
- **Tools used for debugging:** browser DevTools (Network tab for 401/403 responses and JWT headers), FastAPI logs, `docker compose logs`, and pytest tracebacks.
