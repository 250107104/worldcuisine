const SESSION_KEY = "worldcuisine:access-token";

export const getToken = () => sessionStorage.getItem(SESSION_KEY);
export const clearToken = () => sessionStorage.removeItem(SESSION_KEY);

export async function accountRequest(path, { method = "GET", body, token } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(path, { method, headers, body: JSON.stringify(body) });
  } catch {
    throw new Error("Could not reach WorldCuisine. Check that FastAPI is running and try again.");
  }

  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const message = response.status === 404 && !data?.detail
      ? "Open WorldCuisine at http://127.0.0.1:8000/index.html."
      : data?.detail || `WorldCuisine could not complete the request (${response.status}).`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data;
}

export function getAccountId(token = getToken()) {
  if (!token) return null;
  try {
    const payload = token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/");
    const { sub, exp } = JSON.parse(atob(payload));
    if (typeof sub === "string" && sub && Number.isFinite(exp) && exp * 1000 > Date.now()) {
      return sub;
    }
  } catch {
    return null;
  }
  return null;
}

export function profilePath(token) {
  // FastAPI verifies the token signature and resource ownership for API writes and reads.
  const accountId = getAccountId(token);
  if (accountId) return `/users/${encodeURIComponent(accountId)}`;
  throw Object.assign(new Error("Your session has expired. Log in again."), { status: 401 });
}

export async function login(credentials) {
  const { access_token: token } = await accountRequest("/auth/login", { method: "POST", body: credentials });
  const profile = await accountRequest(profilePath(token), { token });
  sessionStorage.setItem(SESSION_KEY, token);
  return profile;
}
