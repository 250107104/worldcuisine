"""Store a TheMealDB recipe when the website first saves it to an account."""
import os
from typing import Annotated
from urllib.parse import quote

import httpx
from fastapi import APIRouter, Depends, Path
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert

from app.core.exceptions import AppError, ConflictError, NotFoundError
from app.db import DBSession
from app.dependencies import get_current_user
from app.import_catalog import CatalogError, clean, country_fields, fetch_rows, recipe_fields
from app.models import Country, Dish

router = APIRouter(prefix="/catalog", tags=["Dishes"], dependencies=[Depends(get_current_user)])


class CatalogUnavailable(AppError):
    status_code = 503
    code = "catalog_unavailable"


@router.put("/mealdb/{meal_id}", response_model=dict[str, str],
            summary="Make a TheMealDB recipe available for personal collections and reviews")
def store_meal(session: DBSession, meal_id: Annotated[str, Path(pattern=r"^[0-9]{1,24}$")]):
    dish_id = f"mealdb-{meal_id}"
    if session.get(Dish, dish_id) is not None:
        return {"dish_id": dish_id}

    key = quote(os.getenv("THEMEALDB_API_KEY", "1"), safe="")
    country_id = None
    try:
        with httpx.Client(base_url=f"https://www.themealdb.com/api/json/v1/{key}/", timeout=8,
                          follow_redirects=True) as client:
            rows = fetch_rows(client, "lookup.php", i=meal_id)
            row = next((item for item in rows if clean(item.get("idMeal")) == meal_id), None)
            if row is None:
                raise NotFoundError("This recipe is no longer available in TheMealDB.")

            area = clean(row.get("strArea"))
            country = country_fields(clean(row.get("strCountry")), area)
            if country is None and area and area.lower() != "unknown":
                local = list(session.scalars(select(Country).where(func.lower(Country.cuisine) == area.lower())))
                if len(local) == 1:
                    country_id = local[0].id
                else:
                    matches = [
                        entry for entry in fetch_rows(client, "list.php", a="list")
                        if clean(entry.get("strArea")).lower() == area.lower()
                    ]
                    if len(matches) == 1:
                        country = country_fields(clean(matches[0].get("strCountry")), area)

            if country is not None:
                country_id = store_country(session, country)
            elif country_id is None:
                country_id = store_country(session, {
                    "id": "unknown", "iso2": "zz", "iso3": "ZZZ",
                    "name": "Unknown", "cuisine": "Unknown",
                })
    except CatalogError as exc:
        raise CatalogUnavailable("Could not reach TheMealDB. Check the server connection and try again.") from exc

    fields = recipe_fields(row, country_id)
    if fields is None:
        raise CatalogUnavailable("TheMealDB returned incomplete recipe data. Try again later.")
    session.execute(insert(Dish).values(**fields).on_conflict_do_nothing())
    if session.get(Dish, dish_id) is None:
        raise ConflictError("A recipe with the same name and country already exists under another ID.")
    return {"dish_id": dish_id}


def store_country(session: DBSession, fields: dict) -> str:
    session.execute(insert(Country).values(**fields).on_conflict_do_nothing())
    return session.scalar(select(Country.id).where(Country.iso2 == fields["iso2"]))


@router.put("/countries/{iso2}", response_model=dict[str, str],
            summary="Resolve a TheMealDB country for the Culinary Passport")
def ensure_country(session: DBSession, iso2: Annotated[str, Path(pattern=r"^[a-z]{2}$")]):
    country_id = session.scalar(select(Country.id).where(Country.iso2 == iso2))
    if country_id is not None:
        return {"country_id": country_id}

    key = quote(os.getenv("THEMEALDB_API_KEY", "1"), safe="")
    try:
        with httpx.Client(base_url=f"https://www.themealdb.com/api/json/v1/{key}/", timeout=8,
                          follow_redirects=True) as client:
            for row in fetch_rows(client, "list.php", a="list"):
                name, area = clean(row.get("strCountry")), clean(row.get("strArea"))
                fields = country_fields(name, area) if name and area else None
                if fields is not None and fields["iso2"] == iso2:
                    return {"country_id": store_country(session, fields)}
    except CatalogError as exc:
        raise CatalogUnavailable("Could not load countries from TheMealDB. Try again later.") from exc
    raise NotFoundError("This country was not found in TheMealDB.")
