public record Factor(Guid id, string edition, string source_code, string method, string gas, string numerator, string denominator,
    decimal value, DateOnly valid_from, DateOnly valid_to, string gwp_version, string source_citation, string hash, decimal? uncertainty_pct);
public record Activity(Guid id, Guid document_id, string filename, string hash, JsonObject locator, string number, string serial, string seller,
    string category, string unit, decimal quantity, DateOnly start, DateOnly end, string edition, string quality, decimal? uncertainty,
    int revision, Guid author_id, bool requires_approval, bool? approved, string? reason, string? decision, Guid? reviewer_id,
    JsonObject inputs, string content_hash);
public record Product(string code, string cn, decimal output, decimal ratio, decimal precursor_mass, decimal precursor_see, string route);
public record Inventory(Guid period, string facility, string organization, string sector, DateOnly start, DateOnly end,
    JsonObject profile, List<Activity> rows, List<Factor> factors, Product[] products);
public record Entry(Guid activity, string line, DateOnly start, DateOnly end, int scope, Factor factor, decimal quantity,
    string formula, decimal? gas_kg, decimal gwp, decimal tco2e, decimal? uncertainty);
public record Allocation(Product product, decimal attributed, decimal intensity);
public record Report(List<Entry> entries, SortedDictionary<string, decimal> totals, decimal total, List<string> blockers,
    List<string> warnings, List<Allocation> allocations);

public static class Engine
{
    public const string Version = "test-1.0.0";
    public static decimal Gwp(string gas, string version) => (gas, version) switch
    {
        ("CO2", _) => 1,
        ("CH4", "AR5") => 28,
        ("N2O", "AR5") => 265,
        ("CH4", "AR6") => 29.8m,
        ("N2O", "AR6") => 273,
        _ => throw new Failure(422, "GWP_MISSING")
    };
    public static decimal Market(decimal power, decimal matched, decimal contract, decimal residual)
    {
        Require(matched >= 0 && matched <= power && contract >= 0 && residual >= 0, "INVALID_CERTIFICATE");
        return Round(matched * contract + (power - matched) * residual);
    }
    static decimal Round(decimal x) => decimal.Round(x, 12, MidpointRounding.ToEven);
    public static List<Allocation> Allocate(decimal total, Product[] products)
    {
        if (products.Length == 0) return [];
        Require(products.All(p => p.output > 0 && Round(p.output) == p.output && p.ratio > 0 && decimal.Round(p.ratio, 15) == p.ratio && p.precursor_mass >= 0 && p.precursor_see >= 0
            && !string.IsNullOrWhiteSpace(p.route) && !string.IsNullOrWhiteSpace(p.code)
            && p.cn is { Length: 8 } && p.cn.All(char.IsAsciiDigit)) &&
            products.Select(p => p.code).Distinct().Count() == products.Length && products.Sum(p => p.ratio) == 1, "CBAM_INPUT");
        var remaining = total;
        List<Allocation> result = [];
        foreach (var p in products.OrderBy(p => p.code, StringComparer.Ordinal))
        {
            var attributed = result.Count == products.Length - 1 ? remaining : Round(total * p.ratio);
            remaining -= attributed;
            result.Add(new(p, attributed, Round((attributed + p.precursor_mass * p.precursor_see) / p.output)));
        }
        return result;
    }
    public static Report Calculate(Inventory input)
    {
        var errors = new List<string>();
        var warnings = new List<string>();
        var entries = new List<Entry>();
        var totals = new SortedDictionary<string, decimal>(StringComparer.Ordinal);
        var business = Vietnam.Live(input.profile);
        if (!business && input.profile.Str("mode") != "TEST_ONLY") errors.Add("TEST_FACTORS_FORBIDDEN");
        if (input.rows.Count == 0) errors.Add("EMPTY_PERIOD");
        if (input.profile["pending"]?.GetValue<int>() > 0) errors.Add("REVIEW_PENDING");
        var expected = input.profile["expected"]!.Deserialize<string[]>()!;
        if(business && expected.Contains("GRID") && input.profile["gridYear"]?.GetValue<int>()!=input.start.Year)
        {
            if(string.IsNullOrWhiteSpace(input.profile.Str("gridReason"))) errors.Add("GRID_BASIS_REQUIRED");
            warnings.Add("GRID_PROXY");
        }
        foreach (var row in input.rows)
        {
            if (business && (row.edition!=Vietnam.EditionFor(input.profile) || !expected.Contains(row.category))) {
                errors.Add("SOURCE_PROFILE_MISMATCH "+row.number);continue;
            }
            if (business && row.quality=="ESTIMATED") warnings.Add("ESTIMATED "+row.number);
            if (row.requires_approval && row.approved != true)
            {
                errors.Add("APPROVAL_REQUIRED " + row.number);
                continue;
            }
            var grid = business && row.category=="GRID";
            var candidates = input.factors.Where(f => f.edition == row.edition && f.source_code == row.category &&
                f.gwp_version == input.profile.Str("gwp") && (grid ? f.valid_from.Year==input.profile["gridYear"]?.GetValue<int>() : f.valid_from < row.end && f.valid_to > row.start)).ToList();
            var bounds = candidates.SelectMany(f => new[] { f.valid_from, f.valid_to }).Append(row.start).Append(row.end)
                .Where(d => d >= row.start && d <= row.end).Distinct().Order().ToArray();
            for (int i = 1; i < bounds.Length; i++)
            {
                var a = bounds[i - 1]; var b = bounds[i];
                var current = candidates.Where(f => grid || f.valid_from <= a && f.valid_to >= b).OrderBy(f => f.gas, StringComparer.Ordinal).ToList();
                string[] gases = business ? (row.category=="GRID" ? ["CO2"] : row.category=="FREIGHT"?["CO2e"]:row.category.StartsWith("R")?[row.category]:["CH4","CO2","N2O"]) : row.category switch { "DO" => ["CH4", "CO2", "N2O"], "GRID" or "FREIGHT" => ["CO2e"], _ => [row.category] };
                if (!current.Select(f => f.gas).SequenceEqual(gases))
                {
                    errors.Add((current.Count > gases.Length ? "FACTOR_AMBIGUOUS " : "FACTOR_MISSING ") + row.number);
                    continue;
                }
                var quantity = Quantity.Portion(row.quantity, row.start, row.end, a, b);
                foreach (var f in current)
                {
                    var entry = business ? Vietnam.Compute(row,quantity,a,b,f,input.profile) : Compute(row, quantity, a, b, f);
                    entries.Add(entry);
                    totals[entry.line] = totals.GetValueOrDefault(entry.line) + entry.tco2e;
                }
            }
        }
        foreach (var source in expected)
        {
            var series = input.rows.Where(x => x.category == source).ToArray();
            List<decimal> monthly = [];
            for (var a = input.start; a < input.end; a = a.AddMonths(1))
            {
                var b = a.AddMonths(1);
                var rows = series.Where(x => x.start < b && x.end > a).ToList();
                if (rows.Count == 0) errors.Add($"MISSING_{source} {a:yyyy-MM}");
                decimal amount = rows.Sum(x => Quantity.Portion(x.quantity, x.start, x.end, x.start > a ? x.start : a, x.end < b ? x.end : b));
                if (monthly.Count >= 3 && amount > 2.5m * monthly.TakeLast(3).Average()) warnings.Add($"SPIKE_{source} {a:yyyy-MM}");
                monthly.Add(amount);
            }
        }
        if (input.rows.Any(x => x.uncertainty == null)) warnings.Add("UNCERTAINTY_UNKNOWN");
        decimal direct = entries.Where(x => x.scope == 1).Sum(x => x.tco2e);
        return new(entries, totals, totals.Values.Sum(), errors, warnings, Allocate(direct, input.products));
    }

    static Entry Compute(Activity row, decimal q, DateOnly start, DateOnly end, Factor f)
    {
        decimal? mass = null;
        decimal multiplier = 1;
        int scope;
        decimal t;
        string formula;
        switch (row.category)
        {
            case "GRID":
                Require(row.unit == "kWh" && f.denominator == "MWh" && f.numerator == "tCO2e" && f.method == "LOCATION", "UNIT_MISMATCH");
                scope = 2; t = q / 1000 * f.value; formula = "kWh / 1000 × EF"; break;
            case "DO":
                Require(row.unit == "L" && f.denominator == "TJ" && f.numerator == "kg" && f.method == "DIRECT", "UNIT_MISMATCH");
                scope = 1; multiplier = Gwp(f.gas, f.gwp_version);
                mass = Round(q * 0.84m * 43 / 1000000 * f.value);
                t = mass.Value * multiplier / 1000; formula = "L × 0.84 kg/L × 43 MJ/kg / 10⁶ × EF × GWP / 1000"; break;
            case "FREIGHT":
                Require(row.unit == "tkm" && f.denominator == "tkm" && f.numerator == "kgCO2e" && f.method == "VALUE_CHAIN", "UNIT_MISMATCH");
                scope = 3; t = q * f.value / 1000; formula = "tkm × EF / 1000"; break;
            default:
                Require(row.unit == "kg" && f.denominator == "kg" && f.numerator == "kgCO2e" && f.method == "DIRECT", "UNIT_MISMATCH");
                scope = 1; t = q * f.value / 1000; formula = "kg × GWP / 1000"; break;
        }
        decimal? uncertainty = null;
        if (row.uncertainty is decimal u && f.uncertainty_pct is decimal v)
            uncertainty = decimal.Round((decimal)Math.Sqrt((double)(u * u + v * v)), 6);
        return new(row.id, $"S{scope}.{row.category}.{f.gas}", start, end, scope, f, q, formula, mass, multiplier, Round(t), uncertainty);
    }
}
