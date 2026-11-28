"""Grid cells and distance, so nearby complaints can be found with plain Firestore queries."""
import math

from .config import CELL_DEG, CITY_LAT

CELL_LNG = CELL_DEG / math.cos(math.radians(CITY_LAT))


def cell_key(lat: float, lng: float) -> str:
    return f"{math.floor(lat / CELL_DEG)}_{math.floor(lng / CELL_LNG)}"


def neighbour_cells(lat: float, lng: float) -> list[str]:
    """The 3 x 3 block of cells around a point (covers 500 m on every side)."""
    i, j = math.floor(lat / CELL_DEG), math.floor(lng / CELL_LNG)
    return [f"{i + a}_{j + b}" for a in (-1, 0, 1) for b in (-1, 0, 1)]


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))
