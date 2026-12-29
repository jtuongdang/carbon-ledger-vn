using System.Text.RegularExpressions;
public static class Companies
{
    public record Profile(int Year,string[] Expected,int? GridYear,string? GridReason,string Boundary,string Address,string Representative,string Infrastructure,decimal? FreightFactor=null,string? FreightBasis=null,string? Registration=null,string? Industry=null,string? DataSystem=null,string? Sinks=null);
    record NewSite(string Code,string Facility,Profile Profile);
    record Company(string CompanyName,string Tax,string Facility,string Operator,string Password,Profile Profile);
    static string Text(string? s,int max=300)
    {
        Require(!string.IsNullOrWhiteSpace(s)&&s.Length<=max&&!s.Any(char.IsControl),"INVALID_PROFILE");
        return s!.Trim();
    }
    static async Task<Guid> CreatePeriod(LedgerDb db,Guid facility,string tax,Profile p)
    {
        Require(p!=null && p.Year>=2023 && p.Year<=DateTime.UtcNow.Year+1,"INVALID_YEAR");
        var expected=p!.Expected?.Distinct().Order(StringComparer.Ordinal).ToArray()??[];
        Require(expected.Length>0 && expected.All(x=>x=="FREIGHT"||Vietnam.Catalog.Any(f=>f.source==x)),"INVALID_SOURCES");
        var grid=expected.Contains("GRID");
        if(grid){
            Require(p.GridYear<=p.Year&&Vietnam.Catalog.Any(f=>f.year==p.GridYear && f.year!=null && DateOnly.Parse(f.published)<=DateOnly.FromDateTime(DateTime.UtcNow)),"GRID_YEAR");
            if(p.GridYear!=p.Year) Require(p.GridReason?.Trim().Length>=10,"GRID_BASIS_REQUIRED");
        }
        var freight=expected.Contains("FREIGHT");
        if(freight)Require(p.FreightFactor is >0 and <10000 && decimal.Round(p.FreightFactor.Value,12)==p.FreightFactor && p.FreightBasis?.Trim().Length>=10,"FREIGHT_REQUIRED");
        var freightDate=DateTime.UtcNow.ToString("yyyy-MM-dd");
        static string? Detail(string? value) => string.IsNullOrWhiteSpace(value) ? null : Text(value,600);
        var profile=Json(new {registration=Detail(p.Registration),industry=Detail(p.Industry),dataSystem=Detail(p.DataSystem),sinks=Detail(p.Sinks),mode="BUSINESS",edition=Vietnam.Edition,gwp="AR5",expected,tax,freightDate=freight?freightDate:null,freightFactor=freight?p.FreightFactor:null,freightBasis=freight?Text(p.FreightBasis):null,
            gridYear=grid?p.GridYear:null,gridReason=grid&&p.GridYear!=p.Year?Text(p.GridReason):null,
            address=Text(p.Address),representative=Text(p.Representative),boundary=Text(p.Boundary,600),infrastructure=Text(p.Infrastructure,600)});
        if((await db.Rows($"select id from emission_factors where edition={Vietnam.Edition} limit 1")).Count==0){
            foreach(var f in Vietnam.Catalog){
                var start=f.year.HasValue?new DateOnly(f.year.Value,1,1):DateOnly.Parse(f.published);
                var end=f.year.HasValue?start.AddYears(1):new DateOnly(2100,1,1);
                await db.Exec($"""
                    insert into emission_factors(org_id,edition,method,source_code,region,gas,numerator,denominator,
                    value,valid_from,valid_to,gwp_version,source_citation,source_hash,published_on)
                    values({db.Org},{Vietnam.Edition},{(f.year.HasValue?"LOCATION":"DIRECT")},{f.source},'VN',{f.gas},{f.numerator},{f.denominator},
                    {f.value},{start},{end},'AR5',{f.citation},{Convert.FromHexString(f.digest)},{DateOnly.Parse(f.published)})
                    """);
            }
        }
        var id=Guid.NewGuid();
        if(freight){
            var ef=Vietnam.Freight(p.FreightFactor!.Value,Text(p.FreightBasis),freightDate);
            var start=new DateOnly(p.Year,1,1);
            await db.Exec($"""
                insert into emission_factors(org_id,edition,method,source_code,region,gas,numerator,denominator,
                  value,valid_from,valid_to,gwp_version,source_citation,source_hash,published_on)
                values({db.Org},{Vietnam.Edition},'VALUE_CHAIN','FREIGHT',{"VN-"+id},'CO2e','kgCO2e','tkm',
                  {ef.value},{start},{start.AddYears(1)},'AR5',{ef.citation},{Convert.FromHexString(ef.digest)},current_date)
                """);
        }
        await db.Exec($"""
            insert into reporting_periods(org_id,id,facility_id,span,profile)
            values({db.Org},{id},{facility},daterange(make_date({p.Year},1,1),make_date({p.Year+1},1,1)),{profile}::jsonb)
            """);
        await db.Audit("CREATE_PERIOD",id,"Business inventory",new {facility,p.Year,expected});
        return id;
    }
    public static void Routes(WebApplication app,RouteGroupBuilder api)
    {
        app.MapGet("/references",(HttpContext ctx)=>{
            Identity.User(ctx);
            return Results.Ok(new{edition=Vietnam.Edition,items=Vietnam.Catalog});
        });
        app.MapPost("/companies",async(HttpContext ctx,LedgerDb db,Company body)=>{
            var actor=Identity.User(ctx);
            Require(actor==Identity.Owner,"FORBIDDEN",403);
            Require(Identity.Strong(ctx),"MFA_REQUIRED",403);
            var name=Text(body.CompanyName,160);
            var tax=Text(body.Tax,14);
            Require(Regex.IsMatch(tax,@"^[0-9]{10}(-?[0-9]{3})?$"),"INVALID_TAX");
            tax=tax.Replace("-","");
            var login=Text(body.Operator,48).ToLowerInvariant();
            Require(Regex.IsMatch(login,@"^[a-z][a-z0-9._-]{3,47}$"),"INVALID_OPERATOR");
            var org=Guid.NewGuid();
            var facility=Guid.NewGuid();
            var pwd=Identity.Password(login,body.Password);
            await using var tx=await db.Database.BeginTransactionAsync();
            await db.Scope(org,true);
            db.User=actor;
            var editor=await db.One($"select onboard({actor},{org},{name},{tax},{login},{pwd}) id");
            await db.Exec($"insert into facilities(org_id,code,id,name,sector) values({org},'F01',{facility},{Text(body.Facility)},'Sản xuất')");
            await db.Audit("ONBOARD",org,"New company",new{facility,editor=editor.Id()});
            var period=await CreatePeriod(db,facility,tax,body.Profile);
            await tx.CommitAsync();
            return Results.Json(new {org,period,facility},statusCode:201);
        });
        Management.Routes(api);
        api.MapPost("/sites",async(NewSite body,LedgerDb db)=>{
            db.Allow("HSE_MANAGER");
            Require(Identity.Business(db.Org)&&db.User==Identity.Owner,"OWNER_REQUIRED",403);
            var tax=(await db.One($"select profile->>'tax' tax from reporting_periods limit 1")).Str("tax");
            var facility=Guid.NewGuid();
            await db.Exec($"insert into facilities(org_id,code,id,name,sector) values({db.Org},{Text(body.Code,24).ToUpperInvariant()},{facility},{Text(body.Facility)} ,'Sản xuất')");
            var period=await CreatePeriod(db,facility,tax,body.Profile);
            await db.Audit("SITE_ADD",facility,"New facility",new{body.Code,body.Facility});
            return Results.Json(new{facility,period},statusCode:201);
        });
        api.MapPost("/facilities/{facility:guid}/business-periods",async(Guid facility,Profile body,LedgerDb db)=>{
            db.Allow("HSE_MANAGER");
            Require(Identity.Business(db.Org),"BUSINESS_ONLY");
            var first=await db.One($"select profile->>'tax' tax from reporting_periods where facility_id={facility} limit 1");
            return Results.Json(new {period=await CreatePeriod(db,facility,first.Str("tax"),body)},statusCode:201);
        });
    }
}
