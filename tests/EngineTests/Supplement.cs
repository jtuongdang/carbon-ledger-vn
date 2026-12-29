using static ExtensionBook;
static class Supplement
{
    public static void Test()
    {
        var sample=new Item("DIRECT","WATER","2026-02-17","Meter 2","Anaerobic","100","m3","0.5","Operator factor","CH4","28","10","","Captured");
        Summary Run(params Item[] rows)=>Calculate(new("2026","1.234",false,rows));
        void Check(bool ok){if(!ok) throw new Exception("Supplement failure");}
        void Reject(string code,params Item[] rows){
            try { Run(rows); throw new Exception("Expected "+code); } catch(Failure e) when(e.Message==code) {}
        }
        var line=sample with {gas="CO2e",gwp="1",captured="0",note="",quantity="10",factor="2"};
        var scope=Enumerable.Range(1,15).Select(i=>line with {kind="S3",code=i.ToString()}).ToArray();
        foreach(var i in new[]{3,8}){
            try{Calculate(new("2026","1.234",true,[scope[i]]));throw new Exception("Freight overlap");}
            catch(Failure e) when(e.Message=="FREIGHT_OVERLAP"){}
        }
        var totals=Run([sample,line with {code="PROCESS"},line with {code="WASTE"},..scope]);
        Check(totals.direct=="1.16" && totals.scope3.Count==15 && totals.combined=="2.694");
        Reject("DUPLICATE_REFERENCE",sample,sample);
        Reject("INVALID_RECOVERY",sample with {captured="51"});
        Reject("DECIMAL_REQUIRED",sample with {quantity="-1"});
        Reject("OUTSIDE_PERIOD",sample with {date="2024-01-01"});
        Reject("INVALID_CATEGORY",scope[0] with {code="16"});
        var lot=line with {kind="CREDIT",code="IN",unit="tCO2e",product="VN-001"};
        var tx=lot with {code="USE",quantity="3"};
        Reject("INSUFFICIENT_BALANCE",tx);
        Check(Run(lot,tx,lot with {kind="QUOTA"}).balances["CREDIT/VN-001"]=="7");
        var output=line with {kind="PRODUCT",code="OUTPUT",product="A"};
        var product=Run([output,..Stages.Select(stage=>output with {kind="LCA",code=stage})]);
        Check(product.combined=="1.234" && product.products.Single().intensity=="0.01");
        var staff=line with {kind="ESG",code="STAFF",unit="person"};
        Check(Run(staff,staff with {code="WOMEN",quantity="3"}).metrics["WOMEN_PCT"]=="30");
        Reject("INVALID_SUBTOTAL",staff,staff with {code="WOMEN",quantity="11"});
        var good=output with {kind="CBAM",unit="t",note="72010000"};
        var cbam=Run(good,good with {code="DIRECT",unit="tCO2e"},good with {code="PRECURSOR",unit="tCO2e",quantity="5"});
        Check(cbam.goods[0].directPerTonne=="1.5" && cbam.combined=="1.234");
        Console.WriteLine("PASS supplemental direct sources, Scope 3 categories 1–15, lots, lifecycle, ESG, CBAM and exclusions");
    }
}
