using System.Text.RegularExpressions;
using System.Net.Http.Headers;
using static ExtensionBook;

// Connection settings are managed locally, outside the ledger and its portable backups.
// No paths, URLs or credentials are accepted from the renderer.
public static class Exchange
{
    public record Connection(string url,string? token=null,string? format=null,bool enabled=false,string auth="bearer");
    public record Settings(Connection? invoices=null, Connection? sap=null, Connection? factors=null,
        string? share=null,string? shareKey=null,bool shareEnabled=false);
    public record Fetch(string source,string number);
    public record Rate(string kind,string code,string unit,string gas,string factor,string gwp,
                       DateOnly from,DateOnly until,string source);
    public record Catalog(int revision, Rate[] rates);
    public record Packet(string tax,string site,string year,string digest,int revision,Item[] items);
    public record Publish(int revision,string previous);
    static readonly HttpClient Client=new(new HttpClientHandler{AllowAutoRedirect=false,UseCookies=false}){
        Timeout=TimeSpan.FromSeconds(25),MaxResponseContentBufferSize=14_500_000
    };
    static Settings Config(LedgerDb db){
        Require(LocalStore.Enabled,"DESKTOP_ONLY",403);
        var file=Path.Combine(Path.GetDirectoryName(Secret("CARBON_HOME"))!,"connections",db.Org+".json");
        if(!File.Exists(file))return new();
        try {
            var s=JsonSerializer.Deserialize<Settings>(File.ReadAllBytes(file))??throw new JsonException();
            static Connection? Active(Connection? c) => c?.enabled==true ? c : null;
            return new(Active(s.invoices),Active(s.sap),Active(s.factors),s.shareEnabled?s.share:null,
                s.shareEnabled?s.shareKey:null,s.shareEnabled);
        }
        catch {throw new Failure(422,"BAD_CONNECTION");}
    }
    public static async Task<byte[]> Read(Connection endpoint,string suffix,HttpClient? transport=null){
        Require(endpoint.enabled && !string.IsNullOrWhiteSpace(endpoint.url),"NOT_CONFIGURED");
        var address=suffix.StartsWith("/") && endpoint.url.Contains("{number}") ?
            endpoint.url.Replace("{number}",suffix[1..]) : endpoint.url+suffix;
        Require(Uri.TryCreate(address,UriKind.Absolute,out var uri)&&uri!.Scheme=="https"&&
            uri.UserInfo==""&&uri.Fragment=="","BAD_CONNECTION");
        using var request=new HttpRequestMessage(HttpMethod.Get,uri);
        Require(endpoint.auth is "bearer" or "x-api-key","BAD_CONNECTION");
        if(!string.IsNullOrEmpty(endpoint.token)){
            Require(endpoint.token.All(c=>c>=33 && c<=126),"BAD_CONNECTION");
            if(endpoint.auth=="x-api-key")request.Headers.Add("X-API-Key",endpoint.token);
            else request.Headers.Authorization=new AuthenticationHeaderValue("Bearer",endpoint.token);
        }
        try {
            using var response=await (transport??Client).SendAsync(request);
            if(!response.IsSuccessStatusCode)throw new Failure(502,"PROVIDER_ERROR");
            return await response.Content.ReadAsByteArrayAsync();
        } catch(Exception e) when(e is HttpRequestException or TaskCanceledException){throw new Failure(502,"PROVIDER_ERROR");}
    }
    // GetPDF returns a complex type. Its BillingDocumentBinary property holds the file in base64.
    public static byte[] SapPdf(byte[] content){
        byte[] pdf;
        try{
            var result=JsonNode.Parse(content)?["d"]?["GetPDF"]?["BillingDocumentBinary"]?.GetValue<string>();
            pdf=Convert.FromBase64String(result??"");
        }catch(Exception e) when(e is JsonException or FormatException or InvalidOperationException){
            throw new Failure(422,"INVALID_PDF");
        }
        Require(pdf.AsSpan().StartsWith("%PDF-"u8),"INVALID_PDF");
        return pdf;
    }
    public static void Validate(Catalog catalog){
        Require(catalog.revision>0&&catalog.rates is {Length:>0 and <=3000},"INVALID_CATALOG");
        foreach(var r in catalog.rates!){
            Require(r!=null && r.kind is "DIRECT" or "S3" or "LCA" && r.from<=r.until &&
                r.source is {Length:>=3 and <=440},"INVALID_RATE");
            var date=r!.from.ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture);
            var row=new Item(r.kind,r.code,date,"validation","Rate","1",r.unit,r.factor,r.source,r.gas,r.gwp,"0","QA");
            var output=new Item("PRODUCT","OUTPUT",date,"validation","Product","1","t",product:"QA");
            Calculate(new(date[..4],"",false,r.kind=="LCA"?[output,row]:[row]));
        }
        foreach(var group in catalog.rates.GroupBy(r=>(r.kind,r.code,r.unit,r.gas))){
            DateOnly? last=null;
            foreach(var r in group.OrderBy(r=>r.from)){
                Require(last==null || r.from>last,"RATE_OVERLAP");
                last=r.until;
            }
        }
    }
    static (string file,byte[] key,string label) Channel(Settings config,JsonNode core){
        Require(!string.IsNullOrWhiteSpace(config.share)&&Path.IsPathFullyQualified(config.share)
            &&Directory.Exists(config.share)&&config.shareKey is {Length:64}&&core.Str("tax")!="","SHARE_UNAVAILABLE");
        var label=Json(new[]{ExtensionBook.Version,core.Str("tax"),core.Str("code"),core.Str("year")});
        return (Path.Combine(config.share!,Hex(Hash(label))+".clsync"),Convert.FromHexString(config.shareKey!),label);
    }
    public static Packet? Load(string file,byte[] key,string label){
        if(!File.Exists(file))return null;
        var info=new FileInfo(file);
        Require(info.Length is >28 and <=50_000_000 && info.LinkTarget==null,"INVALID_PACKET");
        var bytes=File.ReadAllBytes(file);
        var clear=new byte[bytes.Length-28];
        try{
            using var aes=new AesGcm(key,16);
            aes.Decrypt(bytes.AsSpan(0,12),bytes.AsSpan(28),bytes.AsSpan(12,16),clear,Encoding.UTF8.GetBytes(label));
            return JsonSerializer.Deserialize<Packet>(clear)??throw new Failure(422,"INVALID_PACKET");
        }catch(CryptographicException){throw new Failure(422,"INVALID_PACKET");}
    }
    public static void Store(string file,byte[] key,string label,Packet packet,string previous){
        using var guard=new FileStream(file+".lock",FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);
        Require((Load(file,key,label)?.digest??"")==previous,"SHARE_CONFLICT",409);
        var clear=JsonSerializer.SerializeToUtf8Bytes(packet);
        Require(clear.Length<49_999_972,"TOO_MANY_ROWS");
        var bytes=new byte[clear.Length+28];
        RandomNumberGenerator.Fill(bytes.AsSpan(0,12));
        using var aes=new AesGcm(key,16);
        aes.Encrypt(bytes.AsSpan(0,12),clear,bytes.AsSpan(28),bytes.AsSpan(12,16),Encoding.UTF8.GetBytes(label));
        var temp=file+"."+Guid.NewGuid()+".tmp";
        try{
            using(var stream=new FileStream(temp,FileMode.CreateNew,FileAccess.Write)){
                stream.Write(bytes); stream.Flush(true);
            }
            File.Move(temp,file,true);
        }finally{File.Delete(temp);}
    }
    public static void Routes(RouteGroupBuilder api){
        var group=api.MapGroup("/periods/{period:guid}/supplement");
        group.MapGet("/connections/template",async(Guid period,LedgerDb db)=>{
            db.Allow("HSE_MANAGER");
            await ExtensionsApi.Core(db,period);
            Require(LocalStore.Enabled,"DESKTOP_ONLY",403);
            // Build a fresh, disabled template. Never return the actual configuration.
            var example=new Settings(new("","","xml"),new("","","pdf"),new("","","json"),"","");
            return Results.File(JsonSerializer.SerializeToUtf8Bytes(example,new JsonSerializerOptions{WriteIndented=true}),
                "application/json",db.Org+".json");
        });
        group.MapGet("/connections",async(Guid period,LedgerDb db)=>{
            db.Allow("HSE_MANAGER","EDITOR");
            await ExtensionsApi.Core(db,period);
            var c=Config(db);
            return new { invoices=c.invoices!=null,sap=c.sap!=null,factors=c.factors!=null,share=c.share!=null };
        });
        group.MapPost("/invoice",async(Guid period,LedgerDb db,Objects store,Fetch body)=>{
            db.Allow("HSE_MANAGER");
            var core=await ExtensionsApi.Core(db,period);
            var settings=Config(db);
            Require(body.number!=null&&Regex.IsMatch(body.number,@"\A[A-Za-z0-9_-]{1,64}\z"),"INVALID_DOCUMENT");
            var sap=body.source=="SAP";
            Require(sap || body.source=="INVOICE","INVALID_SOURCE");
            var endpoint=(sap?settings.sap:settings.invoices)??throw new Failure(422,"NOT_CONFIGURED");
            Require(sap || endpoint.format is null or "pdf" or "xml","BAD_CONNECTION");
            Require(!sap || !endpoint.url.Contains("{number}"),"BAD_CONNECTION");
            var suffix=sap?"/GetPDF?BillingDocument='"+body.number+"'&$format=json":"/"+body.number;
            // The provider may take up to 25 seconds. Other work in this company goes on meanwhile.
            var bytes=await Read(endpoint,suffix);
            await db.Lock();
            if(sap) bytes=SapPdf(bytes);
            var extension=sap||endpoint.format=="pdf"?".pdf":".xml";
            return await Evidence.Ingest(core.Id("facility_id"),body.source+"-"+body.number+extension,bytes,db,store);
        }).WithMetadata(new LateLock());
        group.MapGet("/factors",async(Guid period,LedgerDb db)=>{
            db.Allow("HSE_MANAGER","EDITOR");
            await ExtensionsApi.Core(db,period);
            var endpoint=Config(db).factors??throw new Failure(422,"NOT_CONFIGURED");
            var raw=await Read(endpoint,"");
            var data=JsonSerializer.Deserialize<Catalog>(raw)??throw new Failure(422,"INVALID_CATALOG");
            Validate(data);
            return new{data.revision,data.rates,hash=Hex(SHA256.HashData(raw))};
        });
        group.MapGet("/sync",async(Guid period,LedgerDb db)=>{
            db.Allow("HSE_MANAGER","EDITOR");
            var core=await ExtensionsApi.Core(db,period);
            var (path,key,label)=Channel(Config(db),core);
            var packet=Load(path,key,label);
            if(packet!=null){
                Require(packet.tax==core.Str("tax")&&packet.site==core.Str("code")&&packet.year==core.Str("year"),"INVALID_PACKET");
                ExtensionsApi.Build(db.Org,period,core,packet.items);
            }
            return Results.Ok(new {packet});
        });
        group.MapPost("/sync",async(Guid period,LedgerDb db,Publish request)=>{
            db.Allow("HSE_MANAGER");
            var core=await ExtensionsApi.Core(db,period);
            var current=await ExtensionsApi.Latest(db,period);
            Require(current!=null&&current.Str("state")=="ACCEPTED"&&current.Str("revision")==request.revision.ToString(),"STALE_VERSION",409);
            ExtensionsApi.Verify(current!);
            var snapshot=current!["snapshot"]!;
            Require(Periods.Digest(core).SequenceEqual(Periods.Digest(snapshot["core"]!)),"CORE_CHANGED",409);
            var (path,key,label)=Channel(Config(db),core);
            var packet=new Packet(core.Str("tax"),core.Str("code"),core.Str("year"),current.Str("digest"),
                request.revision,snapshot["input"]!.Deserialize<Input>()!.items);
            try{Store(path,key,label,packet,request.previous);}
            catch(IOException){throw new Failure(409,"SHARE_CONFLICT");}
            await db.Audit("SHARE_SUPPLEMENT",period,"LAN",new{packet.digest,packet.revision});
            return Results.Ok(new {packet.digest});
        });
    }
}
