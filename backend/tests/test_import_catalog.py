import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.import_catalog import CatalogError, import_catalog
from app.main import app
from app.models import Country, Dish, User
from app.security import create_access_token

RECIPE = {
    "idMeal": "67901", "strMeal": "API Recipe",
    "strCountry": "Italy", "strArea": None, "strCategory": "Pasta",
    "strInstructions": "Make the pasta and serve it hot.",
    "strIngredient1": "pasta", "strMeasure1": "1 cup",
    "strMealThumb": "https://example.com/recipe.jpg", "strTags": "pasta",
}


def api_response(request):
    if request.url.path == "/list.php":
        return httpx.Response(200, json={"meals": [
            {"strCountry": "Italy", "strArea": "Italian"},
            {"strCountry": "Brazil", "strArea": "Brazilian"},
        ]})
    assert request.url.path == "/search.php"
    meals = [RECIPE, RECIPE | {"idMeal": "67902", "strMeal": "Brazilian Meal", "strCountry": None,
                               "strArea": "Brazilian"}] if request.url.params["f"] == "a" else None
    return httpx.Response(200, json={"meals": meals})


def test_import_from_api_and_keep_catalog_on_reset(test_engine, monkeypatch):
    monkeypatch.setenv("JWT_SECRET_KEY", "catalog-test-secret-at-least-32-bytes")
    with Session(test_engine) as session, session.begin():
        session.add(User(id="catalog-admin", username="Catalog Admin", avatar="🍕", bio="", role="admin"))
    user_token, _ = create_access_token("u1")
    admin_token, _ = create_access_token("catalog-admin")
    user_headers = {"Authorization": f"Bearer {user_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    with httpx.Client(transport=httpx.MockTransport(api_response), base_url="https://example.com") as upstream:
        assert import_catalog(test_engine, upstream)["dishes_added"] == 2
        assert import_catalog(test_engine, upstream)["dishes_added"] == 0

    with TestClient(app) as client:
        country = client.get("/countries/brazil").json()
        assert country["name"] == "Brazil" and country["cuisine"] == "Brazilian" and country["dish_count"] == 1
        dish = client.get("/dishes/mealdb-67901").json()
        assert dish["name"] == RECIPE["strMeal"] and dish["country_id"] == "italy"
        assert dish["ingredients"] == [{"name": "pasta", "measure": "1 cup"}]
        assert client.put("/users/u1/reviews/mealdb-67901", headers=user_headers,
                          json={"rating": 5, "text": "I liked this imported recipe."}).status_code == 201
        assert client.post("/admin/reset", headers=admin_headers).status_code == 200
        assert client.get("/dishes/mealdb-67901").status_code == 200
        assert client.get("/users/u1/reviews/mealdb-67901", headers=user_headers).status_code == 404


def test_upstream_error_does_not_partially_change_the_catalog(test_engine, session):
    def failing_response(request):
        if request.url.params.get("f") == "b":
            return httpx.Response(503)
        return api_response(request)

    with httpx.Client(transport=httpx.MockTransport(failing_response), base_url="https://example.com") as upstream:
        with pytest.raises(CatalogError):
            import_catalog(test_engine, upstream)
    assert session.get(Country, "brazil") is None
    assert session.scalar(select(Dish).where(Dish.id == "mealdb-67901")) is None


def test_fastapi_serves_the_website_and_its_public_assets():
    with TestClient(app) as client:
        assert client.get("/index.html").headers["content-type"].startswith("text/html")
        assert client.get("/profile.html").status_code == 200
        assert client.get("/js/storage.js").status_code == 200
        assert client.get("/backend/.env").status_code == 404


def test_website_can_save_the_same_recipe_in_both_lists_and_review_it(monkeypatch):
    from app.routers import catalog

    monkeypatch.setenv("JWT_SECRET_KEY", "catalog-test-secret-at-least-32-bytes")
    lookups = []

    def upstream(client, endpoint, **params):
        lookups.append((endpoint, params))
        return [RECIPE]

    monkeypatch.setattr(catalog, "fetch_rows", upstream)
    token, _ = create_access_token("u1")
    headers = {"Authorization": f"Bearer {token}"}
    user = "/users/u1"
    catalog_path = "/catalog/mealdb/67901"
    dish_id = "mealdb-67901"
    review = {"rating": 5, "text": "Absolutely loved this recipe."}

    with TestClient(app) as client:
        assert client.put(catalog_path).status_code == 401
        assert client.put(catalog_path, headers=headers).json() == {"dish_id": dish_id}
        assert client.put(catalog_path, headers=headers).json() == {"dish_id": dish_id}
        assert lookups == [("lookup.php", {"i": "67901"})]

        for kind in ("watchlist", "favorites", "tried"):
            response = client.post(f"{user}/collections/{kind}?independent=true", headers=headers,
                                   json={"dish_id": dish_id})
            assert response.status_code == 201
        assert client.put(f"{user}/reviews/{dish_id}?mark_tried=false", headers=headers,
                          json=review).status_code == 201
        existing = client.put(f"{user}/reviews/{dish_id}?mark_tried=false&create_only=true", headers=headers,
                              json={"rating": 2, "text": "Old browser review text."}).json()
        assert existing["text"] == review["text"] and existing["rating"] == 5

        assert client.get(f"{user}/collections/watchlist", headers=headers).json()["total"] == 1
        assert client.get(f"{user}/collections/favorites", headers=headers).json()["total"] == 1
        assert client.post(f"{user}/collections/watchlist/{dish_id}/move-to-favorites?allow_existing=true",
                           headers=headers).status_code == 200
        assert client.get(f"{user}/collections/watchlist", headers=headers).json()["total"] == 0
        assert client.get(f"{user}/collections/favorites", headers=headers).json()["total"] == 1
        assert client.delete(f"{user}/reviews/{dish_id}", headers=headers).status_code == 204
        assert client.get(f"{user}/ratings", headers=headers).json()["items"][0]["rating"] == 5


def test_website_passport_persists_recipe_and_country_visits(monkeypatch):
    from app.routers import catalog

    monkeypatch.setenv("JWT_SECRET_KEY", "catalog-test-secret-at-least-32-bytes")
    monkeypatch.setattr(catalog, "fetch_rows", lambda client, endpoint, **params:
                        [{"strCountry": "Brazil", "strArea": "Brazilian"}] if endpoint == "list.php" else [RECIPE])
    token, _ = create_access_token("u1")
    headers = {"Authorization": f"Bearer {token}"}

    with TestClient(app) as client:
        assert client.put("/catalog/countries/br").status_code == 401
        country = client.put("/catalog/countries/br", headers=headers).json()["country_id"]
        assert client.post("/users/u1/passport/stamps", headers=headers, json={"country_id": country}).status_code == 201
        dish = client.put("/catalog/mealdb/67901", headers=headers).json()["dish_id"]
        path = f"/users/u1/explored-dishes/{dish}?stamp_country=true"
        assert client.post(path, headers=headers).json()["newly_explored"] is True
        assert client.post(path, headers=headers).json()["newly_explored"] is False

    with TestClient(app) as client:
        assert client.get("/users/u1/stats", headers=headers).json()["explored"] == 1
        passport = client.get("/users/u1/passport", headers=headers).json()
        assert {stamp["iso2"] for stamp in passport["stamps"] if stamp["explored_at"]} == {"br", "it"}
