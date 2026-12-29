using Npgsql;
using System.Text.Json.Nodes;
using static Helpers;

// Read-only source. The dump and inventory must agree before switching profiles.
var source=new Objects();
var connection=new NpgsqlConnectionStringBuilder{Host="postgres",Database="carbon",Username="postgres",Password=Secret("DB_ADMIN")};
await using var db=new NpgsqlConnection(connection.ConnectionString);
await db.OpenAsync();
await using var cmd=new NpgsqlCommand("""
    SELECT object_key,version_id,encode(sha256,'hex') FROM ledger.evidence_documents
    UNION SELECT object_key,version_id,encode(sha256,'hex') FROM ledger.report_exports ORDER BY 1,2
    """,db);
await using var rows=await cmd.ExecuteReaderAsync();
var inventory=new List<string>();
while(await rows.ReadAsync()){
    string key=rows.GetString(0), version=rows.GetString(1), hash=rows.GetString(2);
    var file=new JsonObject{["object_key"]=key,["version_id"]=version,["hash"]=hash};
    var bytes=await source.Read(file);
    Environment.SetEnvironmentVariable("CARBON_HOME","/out");
    await LocalStore.Put(key,bytes,version);
    await LocalStore.Read(file);
    Environment.SetEnvironmentVariable("CARBON_HOME",null);
    inventory.Add(key+"|"+version+"|"+hash);
}
await File.WriteAllLinesAsync("/out/inventory",inventory);
Console.WriteLine($"Verified {inventory.Count} versions");
