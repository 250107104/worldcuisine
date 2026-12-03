import { accountRequest, clearToken, getToken, profilePath } from "./auth.js";

// The page holds its current view in memory. PostgreSQL is the source of truth.
const collections = { watchlist: [], favorites: [], tried: [] };
let ratings = new Map();
let reviews = [];
const catalogRequests = new Map();
const loaded = new Set();
const loading = new Map();

const kinds = Object.keys(collections);
const personalLists = [...kinds, "ratings", "reviews"];
const websiteId = (id) => /^mealdb-\d+$/.test(id) ? id.slice(7) : `db:${id}`;
const urlId = encodeURIComponent;

function userRequest(path, options = {}) {
  const token = getToken();
  return accountRequest(profilePath(token) + path, { ...options, token });
}

export async function ensureDish(id) {
  const value = String(id);
  if (value.startsWith("db:")) return value.slice(3);
  if (!/^\d{1,24}$/.test(value)) throw new Error("Invalid recipe ID.");
  if (!catalogRequests.has(value)) {
    const request = accountRequest(`/catalog/mealdb/${urlId(value)}`, { method: "PUT", token: getToken() });
    catalogRequests.set(value, request);
    request.catch(() => catalogRequests.delete(value));
  }
  return (await catalogRequests.get(value)).dish_id;
}

async function fetchAll(path) {
  const items = [];
  while (true) {
    const page = await userRequest(`${path}?limit=100&offset=${items.length}`);
    items.push(...page.items);
    if (!page.items.length || items.length >= page.total) return items;
  }
}

function mealFromDish(dish) {
  return {
    id: websiteId(dish.id), dishId: dish.id, name: dish.name, image: dish.image,
    area: dish.country_name, category: dish.category,
  };
}

function mealFromEntry(entry) {
  return { ...mealFromDish(entry.dish), addedAt: entry.added_at };
}

function reviewFromApi(review) {
  const dish = ratings.get(websiteId(review.dish_id))?.dish;
  return {
    id: review.id, mealId: websiteId(review.dish_id), dishId: review.dish_id,
    mealName: review.dish_name, mealImage: dish?.image, area: dish?.country_name, category: dish?.category,
    rating: review.rating, text: review.text, createdAt: review.created_at, updatedAt: review.updated_at,
  };
}

async function loadList(name) {
  if (loaded.has(name)) return;
  if (!loading.has(name)) {
    const path = kinds.includes(name) ? `/collections/${name}` : `/${name}`;
    loading.set(name, fetchAll(path).then((items) => {
      if (kinds.includes(name)) {
        collections[name] = items.map(mealFromEntry);
      } else if (name === "ratings") {
        ratings = new Map(items.map((item) => [websiteId(item.dish.id), item]));
      } else {
        reviews = items.map(reviewFromApi);
      }
      loaded.add(name);
    }).finally(() => loading.delete(name)));
  }
  await loading.get(name);
}

export async function loadPersonalData(lists = personalLists) {
  if (!getToken()) return;
  await Promise.all(lists.filter((name) => name !== "reviews").map(loadList));
  if (lists.includes("reviews")) {
    await loadList("ratings");
    await loadList("reviews");
  }
}

export const getWatchlist = () => collections.watchlist;
export const getFavorites = () => collections.favorites;
export const getTried = () => collections.tried;
export const getReviews = () => reviews;
export const getReview = (id) => reviews.find((review) => review.mealId === String(id));
export const getRating = (id) => ratings.get(String(id))?.rating ?? null;
export const isInWatchlist = (id) => collections.watchlist.some((item) => item.id === String(id));
export const isFavorite = (id) => collections.favorites.some((item) => item.id === String(id));
export const isTried = (id) => collections.tried.some((item) => item.id === String(id));

function upsertItem(kind, entry) {
  const item = mealFromEntry(entry);
  collections[kind] = [item, ...collections[kind].filter((saved) => saved.dishId !== item.dishId)];
}

async function addItem(kind, meal) {
  const dish_id = meal.dishId || await ensureDish(meal.id);
  const entry = await userRequest(`/collections/${kind}?independent=true`, { method: "POST", body: { dish_id } });
  upsertItem(kind, entry);
}

async function removeItem(kind, id) {
  const item = collections[kind].find((saved) => saved.id === String(id));
  if (!item) return;
  await userRequest(`/collections/${kind}/${urlId(item.dishId)}?independent=true`, { method: "DELETE" });
  collections[kind] = collections[kind].filter((saved) => saved.dishId !== item.dishId);
}

export const removeFromWatchlist = (id) => removeItem("watchlist", id);
export const removeFavorite = (id) => removeItem("favorites", id);
export const toggleWatchlist = (meal) => isInWatchlist(meal.id) ? removeFromWatchlist(meal.id) : addItem("watchlist", meal);
export const toggleFavorite = (meal) => isFavorite(meal.id) ? removeFavorite(meal.id) : addItem("favorites", meal);
export const toggleTried = (meal) => isTried(meal.id) ? removeItem("tried", meal.id) : addItem("tried", meal);

export async function moveToFavorites(id) {
  const item = getWatchlist().find((saved) => saved.id === String(id));
  if (!item) return;
  const entry = await userRequest(`/collections/watchlist/${urlId(item.dishId)}/move-to-favorites?allow_existing=true`, {
    method: "POST",
  });
  upsertItem("favorites", entry);
  collections.watchlist = getWatchlist().filter((saved) => saved.dishId !== item.dishId);
}

export async function saveRating(id, rating, meal) {
  const dishId = meal.dishId || await ensureDish(id);
  const item = await userRequest(`/ratings/${urlId(dishId)}`, { method: "PUT", body: { rating } });
  ratings.set(websiteId(item.dish.id), item);
}

export function getAverageRating() {
  const count = ratings.size;
  const sum = [...ratings.values()].reduce((total, { rating }) => total + rating, 0);
  return { count, average: count ? Math.round((sum / count) * 10) / 10 : null };
}

export async function saveReview({ meal, rating, text }) {
  const dishId = meal.dishId || await ensureDish(meal.id);
  const response = await userRequest(`/reviews/${urlId(dishId)}?mark_tried=false`, {
    method: "PUT", body: { rating, text },
  });
  const review = {
    ...reviewFromApi(response),
    mealImage: meal.image, area: meal.area, category: meal.category,
  };
  ratings.set(review.mealId, { rating: review.rating });
  reviews = [review, ...reviews.filter((saved) => saved.dishId !== dishId)];
  return review;
}

export async function deleteReview(mealId) {
  const review = getReview(mealId);
  if (!review) return;
  await userRequest(`/reviews/${urlId(review.dishId)}`, { method: "DELETE" });
  reviews = reviews.filter((saved) => saved.dishId !== review.dishId);
}

export async function getProfileActivity() {
  const [stats, activity, passport] = await Promise.all([
    userRequest("/stats"), userRequest("/activity"), userRequest("/passport"),
  ]);
  return {
    stats, passport,
    activity: activity.map((event) => ({
      ...event, mealId: event.dish_id ? websiteId(event.dish_id) : null, mealName: event.dish_name,
    })),
  };
}

export async function markDishExplored(id) {
  if (!getToken()) return;
  const dishId = await ensureDish(id);
  return userRequest(`/explored-dishes/${urlId(dishId)}?stamp_country=true`, { method: "POST" });
}

export async function markCountryExplored(iso2) {
  const token = getToken();
  if (!token) return;
  const { country_id } = await accountRequest(`/catalog/countries/${urlId(iso2)}`, { method: "PUT", token });
  try {
    return await userRequest("/passport/stamps", { method: "POST", body: { country_id } });
  } catch (error) {
    if (error.status !== 409) throw error;
    const passport = await userRequest("/passport");
    if (!passport.stamps.some((stamp) => stamp.country_id === country_id && stamp.explored_at)) throw error;
  }
}

export async function importPersonalEntry(kind, id, data) {
  const dishId = await ensureDish(id);
  if (kind === "ratings") {
    return userRequest(`/ratings/${urlId(dishId)}?create_only=true`, { method: "PUT", body: data });
  }
  if (kind === "reviews") {
    return userRequest(`/reviews/${urlId(dishId)}?mark_tried=false&create_only=true`, { method: "PUT", body: data });
  }
  try {
    return await userRequest(`/collections/${kind}?independent=true`, { method: "POST", body: { dish_id: dishId } });
  } catch (error) {
    if (error.status !== 409) throw error;
    const items = await fetchAll(`/collections/${kind}`);
    if (!items.some((entry) => entry.dish.id === dishId)) throw error;
  }
}

export function handlePersonalError(error) {
  if (error.status === 401) {
    clearToken();
    window.location.assign("profile.html?login=required");
    return;
  }
  window.alert(error.message);
}
