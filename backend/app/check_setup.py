"""Check the local configuration, PostgreSQL connection and Alembic revision."""

from pathlib import Path

from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError

from app.db import get_engine
from app.security import create_access_token


def main() -> int:
    try:
        engine = get_engine()
        with engine.connect() as connection:
            database = connection.scalar(text("SELECT current_database()"))
            print(f"PostgreSQL OK: {database}", flush=True)
            root = Path(__file__).resolve().parents[1]
            expected = tuple(ScriptDirectory.from_config(Config(str(root / "alembic.ini"))).get_heads())
            actual = MigrationContext.configure(connection).get_current_heads()
            if set(actual) != set(expected):
                print(f"FAIL: database revision is {', '.join(actual) or 'missing'}. Run alembic upgrade head.")
                return 1
            tables = set(inspect(connection).get_table_names())
            required = {"users", "dishes", "collection_entries", "reviews", "ratings", "explored_dishes", "passport_stamps"}
            if missing := required - tables:
                print(f"FAIL: missing tables: {', '.join(sorted(missing))}. Check the database in backend/.env.")
                return 1
            print(f"Migrations OK: {', '.join(actual)}")
        create_access_token("setup-check")
    except SQLAlchemyError as error:
        detail = str(getattr(error, "orig", error))
        if "password authentication failed" in detail:
            print("FAIL: PostgreSQL rejected the username or password in backend/.env.")
        elif "does not exist" in detail:
            print("FAIL: the database in backend/.env does not exist. Create it in PostgreSQL.")
        else:
            print("FAIL: could not access PostgreSQL. Check that it is running and verify backend/.env.")
        return 1
    except RuntimeError as error:
        print(f"FAIL: {error}")
        return 1
    print("JWT configuration OK")
    print("SETUP OK")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
