using System.Text.Json;
using System.Text.Json.Nodes;
// Sealed runs that every later build must reproduce, line by line and to the same checksum.
// Do not regenerate a file to make this pass. A changed result needs a new engine version.
static class Golden
{
    static void Check(bool ok, string what) { if (!ok) throw new Exception("Golden: " + what); }
    static JsonNode Load(string path) => JsonNode.Parse(File.ReadAllText(path))!;
    public static void Run()
    {
        var folder = Path.Combine(AppContext.BaseDirectory, "golden");
        var covered = new HashSet<string>();
        foreach (var path in Directory.GetFiles(folder, "*.json").Order())
        {
            var name = Path.GetFileName(path);
            var data = Load(path);
            var snapshot = data["snapshot"]!;
            var stored = data.Str("checksum");
            var engine = snapshot.Str("engine");
            var expected = snapshot["report"]!.Deserialize<Report>()!;
            var actual = Engines.Run(engine, snapshot["input"]!.Deserialize<Inventory>()!);
            Check(actual.total == expected.total, $"{name} total {actual.total} != {expected.total}");
            Check(actual.totals.SequenceEqual(expected.totals.OrderBy(x => x.Key, StringComparer.Ordinal)), name + " lines");
            Check(actual.entries.SequenceEqual(expected.entries), name + " entries");
            Check(Engines.Replay(snapshot, stored) == (stored, true), name + " checksum");

            if (name == "vn-1.0.0.json")
            {
                var old = snapshot.DeepClone();
                // Include all fractional conversion factors of this legacy run.
                foreach (var e in old["report"]!["entries"]!.AsArray())
                    if (e!.Str("formula").Contains("MJ/kg")) e["formula"] = e.Str("formula").Replace('.', ',');
                var previous = Convert.ToHexString(Periods.Digest(old)).ToLowerInvariant();
                Check(previous != stored && Engines.Replay(old, previous).match, "legacy comma checksum");
                Check(!Engines.Replay(old, stored).match, "altered formula");
            }
            // A changed figure, input or engine name must never be reported as a match.
            foreach (var edit in new Action<JsonNode>[] {
                s => s["report"]!["total"] = expected.total + 0.000000000001m,
                s => s["input"]!["rows"]![0]!["quantity"] = actual.entries[0].quantity + 1000,
                s => s["engine"] = Engines.Versions.First(v => v != engine) })
            {
                var altered = snapshot.DeepClone();
                edit(altered);
                Check(!Engines.Replay(altered, stored).match, name + " accepted an altered snapshot");
            }
            var unknown = snapshot.DeepClone();
            unknown["engine"] = "vn-99.0.0";
            try { Engines.Replay(unknown, stored); Check(false, name + " ran an unknown engine"); }
            catch (Failure e) { Check(e.Message == "ENGINE_UNSUPPORTED", name + " " + e.Message); }
            covered.Add(engine);
        }
        Check(covered.SetEquals(Engines.Versions), "missing sample for " + string.Join(", ", Engines.Versions.Except(covered)));
        Console.WriteLine("PASS golden runs: " + string.Join(", ", covered.Order()) + ", altered and unsupported snapshots rejected");
    }
}
