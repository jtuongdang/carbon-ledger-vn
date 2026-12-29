"""Recompute the golden runs without the C# engine. Factors come from docs/desktop/Phases-5-14.md."""
import json
from collections import defaultdict
from decimal import Decimal as D, ROUND_HALF_EVEN, localcontext
from pathlib import Path

FUEL = {  # kg/TJ: CO2, CH4, N2O
    "ANTHRACITE": ("98300", "10", "1.5"), "DO": ("74100", "3", "0.6"), "FO": ("77400", "3", "0.6"),
    "LPG": ("63100", "1", "0.1"), "NG": ("56100", "1", "0.1"), "DO_ROAD": ("74100", "3.9", "3.9"),
    "PETROL_ROAD": ("69300", "33", "3.2"), "LPG_ROAD": ("63100", "62", "0.2"), "NG_ROAD": ("56100", "92", "3"),
}
GWP = {"CO2": 1, "CH4": 28, "N2O": 265}
HFC = {"R32": "677", "R134A": "1300", "R410A": "1923.5"}
GRID = {2023: "0.6592", 2024: "0.6187"}
TEST = {"DO": ("74000", "3", "0.6"), "GRID": "0.65"}


def r12(x):
    return x.quantize(D("1e-12"), ROUND_HALF_EVEN)


def lines(row, profile):
    q, source, test = row["quantity"], row["category"], profile["mode"] == "TEST_ONLY"
    if source == "GRID":
        factor = TEST["GRID"] if test else GRID[profile["gridYear"]]
        yield "S2.GRID." + ("CO2e" if test else "CO2"), r12(q / 1000 * D(factor))
    elif source == "FREIGHT":
        yield "S3.FREIGHT.CO2e", r12(q * profile["freightFactor"] / 1000)
    elif source in HFC:
        yield "S1." + source, r12(q * D(HFC[source]) / 1000)
    else:
        density, ncv = (D("0.84"), D(43)) if test else (row["inputs"]["Density"], row["inputs"]["Ncv"])
        energy = q if row["unit"] == "TJ" else q * (density if row["unit"] == "L" else 1) * ncv / 10**6
        for gas, factor in zip(GWP, (TEST if test else FUEL)[source]):
            yield f"S1.{source}.{gas}", r12(r12(energy * D(factor)) * GWP[gas] / 1000)


for path in sorted(Path(__file__).with_name("EngineTests").joinpath("golden").glob("*.json")):
    run = json.loads(path.read_text(encoding="utf-8"), parse_float=D)["snapshot"]
    source, report = run["input"], run["report"]
    totals = defaultdict(D)
    with localcontext() as ctx:
        ctx.prec = 60
        for row in source["rows"]:
            assert source["start"] <= row["start"] < row["end"] <= source["end"]
            for line, value in lines(row, source["profile"]):
                totals[line] += value
        assert dict(totals) == {k: D(v) for k, v in report["totals"].items()}, path.name
        assert sum(totals.values()) == report["total"], path.name
    print("PASS independent recalculation", path.name, len(source["rows"]), "rows", report["total"], "tCO2e")
