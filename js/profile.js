// Profile page: profile, stats, Culinary Passport, activity feed
import { AVATARS } from "./storage.js";
import { getProfileActivity, handlePersonalError } from "./personal.js";
import { hasLegacyData, importLegacyData } from "./legacy.js";
import { accountRequest, clearToken, getToken, login, profilePath } from "./auth.js";
import { countries } from "./data.js";
import { esc, recipeUrl, formatDate, formatDateTime, errorBlock, loadingBlock } from "./utils.js";

const $ = (selector) => document.querySelector(selector);

/* ---------- Profile ---------- */
function renderAuthForm(register = true, email = "", message = "") {
  $("#personal-data").hidden = true;
  const title = register ? "Create an account" : "Log in";
  $("#profile-card").innerHTML = `
    <form id="account-form" class="profile-form account-form" method="post">
      <h2>${title}</h2>
      ${register ? `<div class="form-field">
        <label for="account-username">Username</label>
        <input id="account-username" name="username" autocomplete="username" minlength="2" maxlength="24" required>
      </div>` : ""}
      <div class="form-field">
        <label for="account-email">Email</label>
        <input id="account-email" name="email" type="email" autocomplete="${register ? "email" : "username"}" maxlength="254" required>
      </div>
      <div class="form-field">
        <label for="account-password">Password</label>
        <input id="account-password" name="password" type="password" autocomplete="${register ? "new-password" : "current-password"}"
               minlength="${register ? 8 : 1}" maxlength="128" ${register ? 'aria-describedby="password-hint"' : ""} required>
        ${register ? '<small id="password-hint">Use at least 8 characters.</small>' : ""}
      </div>
      <p class="form-message" id="account-message" role="status" ${message ? "" : "hidden"}></p>
      <p class="form-errors" id="account-error" role="alert"></p>
      <div class="form-buttons">
        <button class="btn" type="submit">${register ? "Register" : "Log in"}</button>
        <button class="btn btn-outline" id="switch-account" type="button">${register ? "Log in" : "Create an account"}</button>
      </div>
    </form>`;
  $("#account-email").value = email;
  $("#account-message").textContent = message;
  $("#switch-account").addEventListener("click", () => {
    renderAuthForm(!register, $("#account-email").value);
    $(register ? "#account-email" : "#account-username").focus();
  });
  $("#account-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    body.email = body.email.trim();
    if (register) {
      body.username = body.username.trim();
      if (body.username.length < 2) {
        $("#account-error").textContent = "Username must be at least 2 characters.";
        $("#account-username").focus();
        return;
      }
    }

    const buttons = form.querySelectorAll("button");
    buttons.forEach((button) => { button.disabled = true; });
    $("#account-error").textContent = "";
    try {
      if (register) {
        await accountRequest("/auth/register", { method: "POST", body });
        renderAuthForm(false, body.email, "Account created. Log in with your new password.");
        $("#account-password").focus();
      } else {
        renderProfile(await login(body));
        $("#edit-profile").focus();
      }
    } catch (error) {
      $("#account-error").textContent = error.message;
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
}

function renderProfile(p) {
  $("#profile-card").innerHTML = `
    <div class="avatar" aria-hidden="true">${esc(p.avatar)}</div>
    <div class="profile-info">
      <h2>${esc(p.username)}</h2>
      <p>${p.bio ? esc(p.bio) : "No bio yet."}</p>
      <div class="form-buttons">
        <button id="edit-profile" class="btn btn-small" type="button">Edit profile</button>
        <button id="logout" class="btn btn-small btn-outline" type="button">Log out</button>
      </div>
    </div>`;
  $("#edit-profile").addEventListener("click", () => renderProfileForm(p));
  $("#logout").addEventListener("click", () => {
    clearToken();
    renderAuthForm(false, "", "You are logged out.");
    $("#account-email").focus();
  });
  $("#personal-data").hidden = false;
  $("#legacy-data").hidden = !hasLegacyData();
  $("#import-data").hidden = false;
  $("#import-status").textContent = "";
  loadProfileActivity();
}

function renderProfileForm(p) {
  $("#profile-card").innerHTML = `
    <form id="profile-form" class="profile-form" novalidate>
      <div class="form-field">
        <label for="username">Username</label>
        <input id="username" type="text" maxlength="24" value="${esc(p.username)}" required>
      </div>
      <div class="form-field">
        <label for="bio">Bio</label>
        <textarea id="bio" rows="3" maxlength="160" placeholder="Tell us about your food taste">${esc(p.bio)}</textarea>
      </div>
      <fieldset class="avatar-picker">
        <legend class="label">Avatar</legend>
        ${AVATARS.map((a) => `
          <label class="avatar-option">
            <input type="radio" name="avatar" value="${a}" ${a === p.avatar ? "checked" : ""}>
            <span>${a}</span>
          </label>`).join("")}
      </fieldset>
      <div id="profile-error" class="form-errors" role="alert"></div>
      <div class="form-buttons">
        <button class="btn" type="submit">Save</button>
        <button id="cancel-profile" class="btn btn-outline" type="button">Cancel</button>
      </div>
    </form>`;

  $("#cancel-profile").addEventListener("click", () => renderProfile(p));
  $("#profile-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = $("#username").value.trim();
    if (username.length < 2) {
      $("#username").setAttribute("aria-invalid", "true");
      $("#profile-error").textContent = "Username must be at least 2 characters.";
      return;
    }
    const token = getToken();
    const buttons = e.currentTarget.querySelectorAll("button");
    buttons.forEach((button) => { button.disabled = true; });
    $("#profile-error").textContent = "";
    try {
      const body = {
        username,
        bio: $("#bio").value,
        avatar: document.querySelector('input[name="avatar"]:checked').value,
      };
      renderProfile(await accountRequest(profilePath(token), { method: "PATCH", body, token }));
    } catch (error) {
      if (error.status === 401) {
        clearToken();
        renderAuthForm(false, "", "Your session has expired. Log in again.");
      } else {
        $("#profile-error").textContent = error.message;
      }
    } finally {
      buttons.forEach((button) => { button.disabled = false; });
    }
  });
}

async function loadProfile() {
  const token = getToken();
  if (!token) {
    const loginRequired = new URLSearchParams(window.location.search).get("login") === "required";
    renderAuthForm(!loginRequired, "", loginRequired ? "Log in to use this feature." : "");
    return;
  }
  $("#profile-card").textContent = "Loading your profile…";
  try {
    renderProfile(await accountRequest(profilePath(token), { token }));
  } catch (error) {
    if (error.status === 401) clearToken();
    renderAuthForm(false);
    $("#account-error").textContent = error.status === 401
      ? "Your session has expired. Log in again."
      : error.message;
  }
}

$("#import-data").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const token = getToken();
  const status = $("#import-status");
  button.disabled = true;
  $("#logout").disabled = true;
  $("#edit-profile").disabled = true;
  status.textContent = "Importing your saved data…";
  try {
    const { imported, remaining, firstError } = await importLegacyData();
    if (getToken() !== token) return;
    status.textContent = remaining || firstError
      ? `${imported} entries transferred or already saved. ${remaining} pending. ${firstError}`
      : `${imported} entries transferred or already saved in your account.`;
    button.hidden = !hasLegacyData();
    await loadProfileActivity();
  } finally {
    button.disabled = false;
    if ($("#logout")) $("#logout").disabled = false;
    if ($("#edit-profile")) $("#edit-profile").disabled = false;
  }
});

async function loadProfileActivity() {
  const token = getToken();
  const grid = $("#stats-grid");
  grid.innerHTML = loadingBlock("Loading your account data");
  $("#passport").innerHTML = loadingBlock("Loading your passport");
  $("#activity-feed").replaceChildren();
  try {
    const { stats, activity, passport } = await getProfileActivity();
    if (getToken() !== token) return;
    renderStats(stats);
    renderFeed(activity);
    renderPassport(passport);
  } catch (error) {
    if (getToken() !== token) return;
    if (error.status === 401) return handlePersonalError(error);
    errorBlock(grid, error.message, loadProfileActivity);
    $("#passport").replaceChildren();
  }
}

/* ---------- Stats ---------- */
function renderStats(s) {
  const items = [
    [s.explored, "Dishes explored"],
    [s.tried, "Dishes tried"],
    [s.reviews, "Reviews"],
    [s.favorites, "Favorites"],
    [s.watchlist, "In watchlist"],
    [s.average_rating === null ? "–" : s.average_rating, "Average rating"],
  ];
  $("#stats-grid").innerHTML = items.map(([value, label]) => `<div class="stat"><strong>${value}</strong><span>${label}</span></div>`).join("");
}

/* ---------- Culinary Passport ---------- */
function renderPassport(passport) {
  const explored = passport.stamps.filter((stamp) => stamp.explored_at && countries.some((c) => c.iso2 === stamp.iso2));
  const total = countries.length;
  const percent = Math.round((explored.length / total) * 100);

  const stamps = countries.map((c) => {
    const entry = explored.find((stamp) => stamp.iso2 === c.iso2);
    return `
      <div class="stamp ${entry ? "explored" : ""}">
        <img src="https://flagcdn.com/w80/${c.iso2}.png" alt="Flag of ${esc(c.name)}">
        <strong>${esc(c.name)}</strong>
        <small>${entry ? "Explored " + formatDate(entry.explored_at) : "Not visited yet"}</small>
      </div>`;
  }).join("");

  $("#passport").innerHTML = `
    <p><strong>${explored.length}</strong> of ${total} countries explored (${percent}%)</p>
    <div class="progress" role="progressbar" aria-label="Countries explored" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${explored.length}">
      <div class="progress-bar" style="width:${percent}%"></div>
    </div>
    <div class="passport-grid">${stamps}</div>
    ${explored.length === 0 ? '<p class="state">Open a country page on the <a href="index.html#map">map</a> to get your first stamp.</p>' : ""}`;
}

/* ---------- Activity feed ---------- */
function activityText(a) {
  const name = a.mealName ? `<a href="${recipeUrl(a.mealId)}">${esc(a.mealName)}</a>` : "a dish";
  if (a.type === "watchlist") return `Added ${name} to your watchlist`;
  if (a.type === "rating") return `Rated ${name} ${a.detail} / 5`;
  if (a.type === "review") return `Wrote a review of ${name}`;
  if (a.type === "tried") return `Marked ${name} as tried`;
  if (a.type === "favorite") return `Added ${name} to favorites`;
  return "";
}

function renderFeed(items) {
  $("#activity-feed").innerHTML = items.length
    ? items.map((a) => `<li><span>${activityText(a)}</span><time datetime="${esc(a.at)}">${formatDateTime(a.at)}</time></li>`).join("")
    : '<li><span class="state">No activity yet. Add a dish to your watchlist to get started.</span></li>';
}

loadProfile();
