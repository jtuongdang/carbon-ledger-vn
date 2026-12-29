using System.Globalization;

// Published values. The digest identifies the transcribed record, not a PDF signature.
public record Reference(string source, string gas, decimal value, string citation,
    string published, int? year = null)
{
    public string numerator => year.HasValue ? "tCO2" : source.StartsWith("R")||source=="FREIGHT"?"kgCO2e":"kg";
    public string denominator => year.HasValue ? "MWh" : source.StartsWith("R")?"kg":source=="FREIGHT"?"tkm":"TJ";
    public string digest => Hex(Hash(Json(new {source,gas,value,citation,published,year,numerator,denominator})));
}
public static class Vietnam
{
    public const string Legacy="VN-2626-GRID-v1";
    public const string Edition = "VN-2626-AR5-v2";
    public static string EditionFor(JsonObject profile)=>profile.Str("edition")==Legacy?Legacy:Edition;
    public const string Version = "vn-1.0.0";
    public const string Latest = "vn-2.0.0";
    public static bool Live(JsonObject profile) => profile.Str("mode") == "BUSINESS";
    public static string EngineId(Inventory input) => Live(input.profile) ? (EditionFor(input.profile)==Legacy?Version:Latest) : Engine.Version;
    static Reference Fuel(string source, string gas, decimal value,int item) =>
        new(source,gas,value,$"2626/QĐ-BTNMT · PL I · 1.{item}", "2022-10-10");
    public static readonly Reference[] Catalog = [
        new("GRID","CO2",0.6592m,"1726/BĐKH-PTCBT · điện Việt Nam 2023","2024-12-03",2023),
        new("GRID","CO2",0.6187m,"11232/BNNMT-BĐKH · điện Việt Nam 2024","2026-09-30",2024),
        Fuel("DO","CO2",74100,28),Fuel("DO","CH4",3,29),Fuel("DO","N2O",0.6m,30),
        Fuel("LPG","CO2",63100,34),Fuel("LPG","CH4",1,35),Fuel("LPG","N2O",0.1m,36),
        Fuel("DO_ROAD","CO2",74100,46),Fuel("DO_ROAD","CH4",3.9m,47),Fuel("DO_ROAD","N2O",3.9m,48),
        Fuel("ANTHRACITE","CO2",98300,25),Fuel("ANTHRACITE","CH4",10,26),Fuel("ANTHRACITE","N2O",1.5m,27),
        Fuel("FO","CO2",77400,31),Fuel("FO","CH4",3,32),Fuel("FO","N2O",0.6m,33),
        Fuel("NG","CO2",56100,37),Fuel("NG","CH4",1,38),Fuel("NG","N2O",0.1m,39),
        Fuel("PETROL_ROAD","CO2",69300,49),Fuel("PETROL_ROAD","CH4",33,50),Fuel("PETROL_ROAD","N2O",3.2m,51),
        Fuel("LPG_ROAD","CO2",63100,52),Fuel("LPG_ROAD","CH4",62,53),Fuel("LPG_ROAD","N2O",0.2m,54),
        Fuel("NG_ROAD","CO2",56100,55),Fuel("NG_ROAD","CH4",92,56),Fuel("NG_ROAD","N2O",3,57),
        new("R32","R32",677,"GHG Protocol · GWP100 AR5 · HFC-32","2016-02-01"),
        new("R134A","R134A",1300,"GHG Protocol · GWP100 AR5 · HFC-134a","2016-02-01"),
        new("R410A","R410A",1923.5m,"AR5 · 50% HFC-32 + 50% HFC-125","2016-02-01")
    ];
    public static Reference Freight(decimal value,string basis,string date)=>new("FREIGHT","CO2e",value,basis,date);
    public static Reference Lookup(string source,string gas,int year) =>
        Catalog.SingleOrDefault(r=>r.source==source && r.gas==gas && (r.year==null || r.year==year))
        ?? throw new Failure(422,"FACTOR_MISSING");

    public static void ValidateConversion(string source,string unit,decimal? density,decimal? ncv,string? basis)
    {
        if (source=="GRID") return;
        Require(source=="FREIGHT" || Catalog.Any(x=>x.source==source),"SOURCE_NOT_SUPPORTED");
        Require(!string.IsNullOrWhiteSpace(basis) && basis.Trim().Length>=5,"BASIS_REQUIRED");
        if(source=="FREIGHT"||source.StartsWith("R"))return;
        Require(unit=="TJ" || ncv is >0 and <=100,"NCV_REQUIRED");
        Require(unit!="L" || density is >0 and <=2,"DENSITY_REQUIRED");
    }
    public static Entry Compute(Activity row,decimal q,DateOnly a,DateOnly b,Factor f,JsonObject profile)
    {
        int year = profile["gridYear"]?.GetValue<int>() ?? a.Year;
        var r=row.category=="FREIGHT"?Freight(profile["freightFactor"]!.GetValue<decimal>(),profile.Str("freightBasis"),profile.Str("freightDate")):Lookup(row.category,f.gas,year);
        Require(f.edition==EditionFor(profile) && f.value==r.value && f.hash==r.digest &&
            f.source_citation==r.citation && f.numerator==r.numerator && f.denominator==r.denominator
            && f.gwp_version=="AR5" && f.source_code==row.category,"INVALID_REFERENCE");
        if (row.category=="GRID")
        {
            Require(f.method=="LOCATION" && row.unit=="kWh","UNIT_MISMATCH");
            return new(row.id,"S2.GRID.CO2",a,b,2,f,q,"kWh / 1000 × EF (tCO₂/MWh) × 1",null,1,
                decimal.Round(q/1000*f.value,12),null);
        }
        if(row.category=="FREIGHT"||row.category.StartsWith("R")){
            var transport=row.category=="FREIGHT";
            Require(row.unit==r.denominator&&f.method==(transport?"VALUE_CHAIN":"DIRECT")&&f.value>0,"UNIT_MISMATCH");
            ValidateConversion(row.category,row.unit,null,null,row.inputs.Str("Basis"));
            return new(row.id,transport?"S3.FREIGHT.CO2e":"S1."+row.category,a,b,transport?3:1,f,q,
                transport?"tkm × EF (kgCO₂e/tkm) / 1000":"kg thất thoát × GWP100 / 1000",
                transport?null:q,transport?1:r.value,decimal.Round(q*r.value/1000,12),row.uncertainty);
        }
        Require(f.method=="DIRECT" && row.unit is "L" or "kg" or "TJ","UNIT_MISMATCH");
        decimal? density=row.inputs["Density"]?.GetValue<decimal>();
        decimal? ncv=row.inputs["Ncv"]?.GetValue<decimal>();
        ValidateConversion(row.category,row.unit,density,ncv,row.inputs.Str("Basis"));
        var energy=row.unit=="TJ"?q:q*(row.unit=="L"?density!.Value:1)*ncv!.Value/1000000;
        var mass=decimal.Round(energy*f.value,12);
        var gwp=Engine.Gwp(f.gas,"AR5");
        var formula=row.unit=="TJ"?"TJ": (row.unit=="L"? FormattableString.Invariant($"L × {density} kg/L"):"kg")+FormattableString.Invariant($" × {ncv} MJ/kg / 10⁶");
        return new(row.id,$"S1.{row.category}.{f.gas}",a,b,1,f,q,formula+" × EF × GWP / 1000",
            mass,gwp,decimal.Round(mass*gwp/1000,12),null);
    }
}
