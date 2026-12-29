global using System.Text.Json;
global using System.Text.Json.Nodes;
global using System.Security.Cryptography;
global using System.Text;
global using Microsoft.EntityFrameworkCore;
global using static Helpers;
using Npgsql;

public class Failure(int status, string code) : Exception(code)
{
    public int Status => status;
}

public static class Helpers
{
    public static string Secret(string key) => Environment.GetEnvironmentVariable(key) ?? throw new InvalidOperationException(key);
    public static byte[] Hash(string data) => SHA256.HashData(Encoding.UTF8.GetBytes(data));
    public static string Hex(byte[] data) => Convert.ToHexStringLower(data);
    public static string Json(object? data) => JsonSerializer.Serialize(data);
    public static string Str(this JsonNode row, string name) => row[name]?.ToString() ?? "";
    public static Guid Id(this JsonNode row, string name = "id") => Guid.Parse(row.Str(name));
    public static void Require(bool condition, string code, int status = 422)
    {
        if (!condition) throw new Failure(status, code);
    }
}

// The handler waits for another system first, then calls LedgerDb.Lock() before it writes.
public sealed class LateLock { }

public class LedgerDb(DbContextOptions<LedgerDb> options) : DbContext(options)
{
    public Guid Org, User;
    public string Role = "";
    public void Allow(params string[] roles) => Require(roles.Contains(Role), "FORBIDDEN", 403);
    public Task<int> Exec(FormattableString sql) => Database.ExecuteSqlInterpolatedAsync(sql);
    public async Task<List<JsonNode>> Rows(FormattableString sql)
    {
        var wrapped = System.Runtime.CompilerServices.FormattableStringFactory.Create(
            "SELECT row_to_json(r)::text AS \"Value\" FROM (" + sql.Format + ") r", sql.GetArguments());
        var data = await Database.SqlQuery<string>(wrapped).ToListAsync();
        return data.Select(x => JsonNode.Parse(x)!).ToList();
    }
    public async Task<JsonNode> One(FormattableString sql) =>
        (await Rows(sql)).FirstOrDefault() ?? throw new Failure(404, "NOT_FOUND");

    public async Task Scope(Guid org, bool write)
    {
        Org = org;
        await Exec($"SELECT set_config('app.org_id',{org.ToString()},true)");
        if (write) await Lock();
    }
    // One writer per organization, held until the transaction ends.
    public Task Lock() => Exec($"SELECT pg_advisory_xact_lock(hashtextextended({Org.ToString()},0))");
    public async Task Audit(string action, Guid target, string reason, object detail)
    {
        var last = (await Rows($"select seq,encode(event_hash,'hex') hash from audit_logs order by seq desc limit 1")).FirstOrDefault();
        long seq = last is null ? 1 : last["seq"]!.GetValue<long>() + 1;
        var previous = last is null ? new byte[32] : Convert.FromHexString(last.Str("hash"));
        var stamp = DateTime.UtcNow;
        stamp = stamp.AddTicks(-(stamp.Ticks % 10));
        var body = Json(new { Org, seq, User, action, target, reason, detail, stamp });
        var digest = Hash(Hex(previous) + body);
        await Exec($"""
            insert into audit_logs values({Org},{seq},{User},{action},{target.ToString()},{reason},
              {Json(new { body })}::jsonb,{stamp},{previous},{digest})
            """);
    }
    public async Task Enqueue(Guid id, string type, Guid? document, Guid? run, object payload)
    {
        await Exec($"""
            insert into jobs(org_id,id,kind,document_id,run_id,requested_by,job_key,payload,status)
            values({Org},{id},{type},{document},{run},{User},{Hash(type + document + run + Json(payload))},{Json(payload)}::jsonb,'READY')
            """);
    }
}

