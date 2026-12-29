using System.Globalization;
public static class Quantity
{
    public static decimal Parse(string raw)
    {
        Require(decimal.TryParse(raw, NumberStyles.AllowDecimalPoint, CultureInfo.InvariantCulture, out var value)
            && value >= 0 && value <= 100000000000000m && decimal.Round(value, 9) == value, "INVALID_QUANTITY");
        return value;
    }
    public static (decimal, string) Normalize(string category, decimal value, string unit) =>
        (category, unit.Trim().ToUpperInvariant()) switch
        {
            ("GRID", "KWH") => (value, "kWh"),
            ("GRID", "MWH") => (value * 1000, "kWh"),
            ("DO" or "DO_ROAD" or "LPG" or "ANTHRACITE" or "NG" or "NG_ROAD" or "PETROL_ROAD" or "LPG_ROAD" or "FO","TJ") => (value,"TJ"),
            ("DO" or "DO_ROAD" or "LPG" or "ANTHRACITE" or "NG" or "NG_ROAD" or "PETROL_ROAD" or "LPG_ROAD" or "FO","KG") => (value,"kg"),
            ("DO" or "DO_ROAD" or "LPG" or "ANTHRACITE" or "NG" or "NG_ROAD" or "PETROL_ROAD" or "LPG_ROAD" or "FO","T" or "TẤN") => (value*1000,"kg"),
            ("DO" or "DO_ROAD" or "FO" or "PETROL_ROAD", "L" or "LÍT") => (value, "L"),
            ("FREIGHT", "TẤN-KM" or "TKM") => (value, "tkm"),
            ("R32" or "R410A" or "R134A", "KG") => (value, "kg"),
            _ => throw new Failure(422, "UNIT_MISMATCH")
        };
    public static decimal Portion(decimal total, DateOnly start, DateOnly end, DateOnly a, DateOnly b)
    {
        Require(start <= a && a < b && b <= end, "INVALID_SPAN");
        decimal Cumulative(DateOnly day) => decimal.Round(total * (day.DayNumber - start.DayNumber) / (end.DayNumber - start.DayNumber), 12, MidpointRounding.ToEven);
        return Cumulative(b) - Cumulative(a);
    }
}
