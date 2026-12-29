// Every sealed run names the engine that produced it. Keep each entry reproducible.
// To change a formula, add a new version with its own calculation. Never edit the
// result of a listed version. tests/EngineTests/golden pins what each one must return.
public static class Engines
{
    static readonly Dictionary<string, Func<Inventory, Report>> Known = new(StringComparer.Ordinal)
    {
        [Engine.Version] = Engine.Calculate,
        [Vietnam.Version] = Engine.Calculate,
        [Vietnam.Latest] = Engine.Calculate
    };
    public static IReadOnlyCollection<string> Versions => Known.Keys;
    public static Report Run(string version, Inventory input)
    {
        Require(Known.TryGetValue(version, out var calculate), "ENGINE_UNSUPPORTED");
        return calculate!(input);
    }
    public static (string checksum, bool match) Replay(JsonNode snapshot, string sealedChecksum)
    {
        var engine = snapshot.Str("engine");
        var input = snapshot["input"]!.Deserialize<Inventory>()!;
        var report = Run(engine, input);
        var checksum = Hex(Periods.Digest(new { input, report, engine }));
        // Releases through 1.3.1 interpolated density and NCV in the host culture.
        // Rebuild that exact representation, never copy formulas from the snapshot.
        if (checksum != sealedChecksum && Vietnam.Live(input.profile))
        {
            var legacy = report with { entries = report.entries.Select(e =>
                e.formula.Contains("MJ/kg / 10⁶", StringComparison.Ordinal)
                    ? e with { formula = e.formula.Replace('.', ',') } : e).ToList() };
            var previous = Hex(Periods.Digest(new { input, report = legacy, engine }));
            if (previous == sealedChecksum) checksum = previous;
        }
        // The console and exports show the stored report, so that copy must match as well.
        return (checksum, checksum == sealedChecksum && Hex(Periods.Digest(snapshot)) == sealedChecksum);
    }
}
