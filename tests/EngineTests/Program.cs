using System.Text.Json.Nodes;
static void Equal(decimal actual, decimal expected)
{
    if (actual != expected) throw new Exception($"{actual} != {expected}");
}
DateOnly a = new(2026, 12, 15), b = new(2027, 1, 15), cut = new(2027, 1, 1);
Equal(Quantity.Portion(3100, a, b, a, cut), 1700);
Equal(Quantity.Portion(3100, a, b, cut, b), 1400);
Equal(Quantity.Portion(29, new(2024, 2, 1), new(2024, 3, 1), new(2024, 2, 29), new(2024, 3, 1)), 1);
Equal(Quantity.Normalize("GRID", 1, "MWh").Item1, 1000);
Equal(Engine.Gwp("CH4", "AR6"), 29.8m);
Equal(Engine.Market(10, 4, 0, .7m), 4.2m);
Equal(Engine.Allocate(100, [new("A", "72010000", 50, .6m, 20, 1.5m, "test"), new("B", "72020000", 20, .4m, 0, 0, "test")])[0].intensity, 1.8m);
var row = new Activity(Guid.NewGuid(), Guid.NewGuid(), "file", "hash", new(), "001", "K", "TEST", "GRID", "kWh", 3100, a, b, "v", "INVOICED", null, 1, Guid.NewGuid(), false, null, null, null, null, new(), "hash");
Factor grid = new(Guid.NewGuid(), "v", "GRID", "LOCATION", "CO2e", "tCO2e", "MWh", .65m, a, cut, "AR5", "test", "hash", null);
Inventory input = new(Guid.NewGuid(), "f", "o", "sector", a, b, JsonNode.Parse("""{"mode":"TEST_ONLY","expected":[],"gwp":"AR5"}""")!.AsObject(),
    [row], [grid, grid with { valid_from = cut, valid_to = b, value = .5m }], []);
Equal(Engine.Calculate(input).total, 1.805m);
Equal(Engine.Calculate(input with { factors = [] }).blockers.Count, 1);
Equal(Engine.Calculate(input with { factors = [grid, grid] }).blockers.Count, 2);
Equal(Engine.Calculate(input with
{
    rows = [row with { category = "R32", unit = "kg", quantity = 2 }],
    factors = [grid with { source_code = "R32", gas = "R32", method = "DIRECT", numerator = "kgCO2e", denominator = "kg", value = 677, valid_to = b }]
}).total, 1.354m);
Console.WriteLine("PASS: proration, leap year, conversion, GWP, market, allocation, factor changes, gaps, overlap, R32");

var liveProfile=JsonNode.Parse("""{"mode":"BUSINESS","expected":["GRID"],"gwp":"AR5","gridYear":2024,"gridReason":"QA"}""")!.AsObject();
Factor From(Reference f)=>new(Guid.NewGuid(),Vietnam.Edition,f.source,f.year!=null?"LOCATION":"DIRECT",f.gas,f.numerator,f.denominator,f.value,f.year!=null?new DateOnly(f.year.Value,1,1):a,b,"AR5",f.citation,f.digest,null);
var vn=input with {profile=liveProfile,rows=[row with {edition=Vietnam.Edition,quantity=10000}],factors=[From(Vietnam.Lookup("GRID","CO2",2024))]};
Equal(Engine.Calculate(vn).total,6.187m);
if(!Engine.Calculate(vn).warnings.Contains("GRID_PROXY"))throw new Exception("Proxy");
Equal(Engine.Calculate(vn with {rows=[row]}).entries.Count,0);
foreach(var fuel in new[]{"DO","LPG","DO_ROAD"}){
 var data=JsonNode.Parse("""{"Ncv":43,"Density":0.84,"Basis":"fixture"}""")!.AsObject();
 var act=row with {category=fuel,inputs=data,edition=Vietnam.Edition,unit="TJ",quantity=1};
 var ef=Vietnam.Catalog.Where(x=>x.source==fuel).Select(From).ToList();
 liveProfile["expected"]=new JsonArray(fuel);
 var run=vn with {rows=[act],factors=ef};
 Equal(Engine.Calculate(run).total,fuel=="DO"?74.343m:fuel=="LPG"?63.1545m:75.2427m);
 if(fuel=="DO")Equal(Engine.Calculate(run with {rows=[act with {unit="L",quantity=1000}]}).total,74.343m*0.03612m);
}
Console.WriteLine("PASS VN: 2024 grid, proxy marker, no test edition, DO, LPG, road, L to TJ");
foreach(var (fuel,expectedTotal) in new (string,decimal)[]{("ANTHRACITE",98.9775m),("FO",77.643m),("NG",56.1545m),("PETROL_ROAD",71.072m),("LPG_ROAD",64.889m),("NG_ROAD",59.471m)}){
 var act=row with {category=fuel,inputs=JsonNode.Parse("""{"Basis":"QA test"}""")!.AsObject(),edition=Vietnam.Edition,unit="TJ",quantity=1};
 liveProfile["expected"]=new JsonArray(fuel);
 var inventory=vn with {rows=[act],factors=Vietnam.Catalog.Where(x=>x.source==fuel).Select(From).ToList()};
 Equal(Engine.Calculate(inventory).total,expectedTotal);
}
var legacy=liveProfile.DeepClone().AsObject();
legacy["edition"]=Vietnam.Legacy;legacy["expected"]=new JsonArray("GRID");
var historic=vn with{profile=legacy,rows=[vn.rows[0] with{edition=Vietnam.Legacy}],factors=[vn.factors[0] with{edition=Vietnam.Legacy}]};
Equal(Engine.Calculate(historic).total,6.187m);
if(Vietnam.EngineId(historic)!="vn-1.0.0")throw new Exception("Historic version");
Console.WriteLine("PASS phase 7: six more fuel categories and historical edition");
Golden.Run();
Supplement.Test();
await ExchangeTests.Run();
if(Environment.GetEnvironmentVariable("QA_EU_TEMPLATE") is string inputFile){
    var original=File.ReadAllBytes(inputFile);
    var output=ExtensionExport.OperatorTemplate(original,"Plant & Co","QA facility","2026",["25232100","2523100010"]);
    using var oldWorkbook=new System.IO.Compression.ZipArchive(new MemoryStream(original));
    using var newWorkbook=new System.IO.Compression.ZipArchive(new MemoryStream(output));
    string Read(System.IO.Compression.ZipArchive zip,string name){
        using var stream=new StreamReader(zip.GetEntry(name)!.Open());return stream.ReadToEnd();
    }
    foreach(var entry in oldWorkbook.Entries){
        var after=newWorkbook.GetEntry(entry.FullName)!;
        if(entry.FullName is "xl/worksheets/sheet5.xml" or "xl/worksheets/sheet8.xml"){
            string[] Formulas(string xml)=>System.Xml.Linq.XDocument.Parse(xml).Descendants().Where(x=>x.Name.LocalName=="f").Select(x=>x.Value).ToArray();
            var updated=Read(newWorkbook,entry.FullName);
            if(!Formulas(Read(oldWorkbook,entry.FullName)).SequenceEqual(Formulas(updated))) throw new Exception("Formula changed");
            if(entry.FullName.EndsWith("5.xml")&&(!updated.Contains("Plant &amp; Co")||!updated.Contains("QA facility")))throw new Exception("Mapping");
        }else if(entry.FullName!="xl/workbook.xml"&&entry.Crc32!=after.Crc32) throw new Exception("Unexpected edit");
    }
    Console.WriteLine("PASS official EU operator template v1.0 2026 in memory, two CN codes, formulas retained");
}
