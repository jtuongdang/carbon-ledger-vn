using static ExtensionBook;

public static class ExtensionsApi
{
    public record Request(int revision, string action, string reason, Item[]? items);
    internal static async Task<JsonNode> Core(LedgerDb db, Guid period) => await db.One($"""
        select p.facility_id, f.name facility, f.code, lower(p.span) first_day,upper(p.span) last_day,
            to_char(lower(p.span),'YYYY') AS "year", p.profile->>'tax' tax, r.id run,
            encode(r.checksum,'hex') checksum, coalesce(r.snapshot->'report'->>'total','') total,
            exists (select from jsonb_array_elements(r.snapshot->'input'->'rows') e
                where e->>'category'='FREIGHT') freight
        from reporting_periods p join facilities f on f.org_id=p.org_id and f.id=p.facility_id
        left join calculation_runs r on r.org_id=p.org_id and r.period_id=p.id where p.id={period}
        """);
    internal static async Task<JsonNode?> Latest(LedgerDb db,Guid period,int? revision=null) =>
        (await db.Rows($"""
            select revision,actor,state,reason,created_at,snapshot,encode(digest,'hex') digest
            from extension_versions where period_id={period} and revision<={revision??int.MaxValue}
            order by revision desc limit 1
        """)).FirstOrDefault();
    internal static void Verify(JsonNode version)
    {
        var snapshot=version["snapshot"]!;
        Require(Hex(Periods.Digest(snapshot))==version.Str("digest"),"BOOK_INTEGRITY",409);
        Require(snapshot.Str("version")==ExtensionBook.Version,"BOOK_VERSION",409);
        var input=snapshot["input"]!.Deserialize<Input>()!;
        Require(Periods.Digest(Calculate(input)).SequenceEqual(Periods.Digest(snapshot["report"]!)),"BOOK_REPLAY",409);
    }
    internal static object Build(Guid org,Guid period,JsonNode core,Item[]? items)
    {
        Require(items!=null,"MISSING_ROWS");
        var input=new Input(core.Str("year"),core.Str("total"),core["freight"]!.GetValue<bool>(),items!);
        var report=Calculate(input);
        Require(items!.All(i=>string.CompareOrdinal(i.date,core.Str("first_day"))>=0 &&
            string.CompareOrdinal(i.date,core.Str("last_day"))<0),"OUTSIDE_PERIOD");
        return new {org,period,version=ExtensionBook.Version,core,input,report};
    }
    public static void Routes(RouteGroupBuilder api)
    {
        var routes=api.MapGroup("/periods/{period:guid}/supplement");
        routes.MapGet("",async(Guid period, LedgerDb db,int? revision)=>{
            db.Allow("EDITOR","HSE_MANAGER","VIEWER");
            var core=await Core(db,period);
            var current=await Latest(db,period,revision);
            if(revision!=null) Require(current!=null && current.Str("revision")==revision.ToString(),"NOT_FOUND",404);
            if(current!=null) Verify(current!);
            var history=await db.Rows($"""
                select revision,actor,state,reason,created_at,encode(digest,'hex') digest
                from extension_versions where period_id={period} order by revision desc
                """);
            return new {core,current,history};
        });
        routes.MapPost("",async (Guid period,LedgerDb db,Request req)=>{
            db.Allow("EDITOR","HSE_MANAGER");
            var core=await Core(db,period);
            if(req.action=="PREVIEW") return Results.Ok(Build(db.Org,period,core,req.items));
            var current=await Latest(db,period);
            Require(req.revision==(current?["revision"]?.GetValue<int>()??0),"STALE_VERSION",409);
            Require(req.reason is {Length:>=3 and <=500} && !string.IsNullOrWhiteSpace(req.reason),"REASON_REQUIRED");
            var next=req.revision+1;
            var previous=current?.Str("state");
            object snapshot;
            string status;
            if(req.action is "ACCEPT" or "RETURN"){
                db.Allow("HSE_MANAGER");
                Require(previous=="REVIEW","REVIEW_REQUIRED",409);
                Require(current!.Id("actor")!=db.User,"SEPARATE_REVIEWER",403);
                Verify(current!);
                snapshot=current!["snapshot"]!;
                if(req.action=="ACCEPT"){
                    Require(Periods.Digest(core).SequenceEqual(Periods.Digest(current["snapshot"]!["core"]!)),"CORE_CHANGED",409);
                    var submitted=current["snapshot"]!["input"]!.Deserialize<Input>()!;
                    Require(submitted.items.Length>0,"MISSING_ROWS");
                }
                status=req.action=="ACCEPT"?"ACCEPTED":"RETURNED";
            }else{
                Require(req.action is "SAVE" or "SUBMIT","INVALID_ACTION");
                Require(previous!="REVIEW","AWAIT_REVIEW",409);
                if(req.action=="SUBMIT"){
                    db.Allow("EDITOR");
                    Require(req.items is {Length:>0},"MISSING_ROWS");
                }
                snapshot=Build(db.Org,period,core,req.items);
                status=req.action=="SAVE"?"DRAFT":"REVIEW";
            }
            var digest=Periods.Digest(snapshot);
            await db.Exec($"""
                insert into extension_versions(org_id,period_id,revision,actor,state,reason,snapshot,digest)
                values({db.Org},{period},{next},{db.User},{status},{req.reason},{Json(snapshot)}::jsonb,{digest})
                """);
            await db.Audit("SUPPLEMENT_"+status,period,req.reason,new {revision=next,digest=Hex(digest)});
            return Results.Ok(new {revision=next,state=status,digest=Hex(digest)});
        });
    }
}
