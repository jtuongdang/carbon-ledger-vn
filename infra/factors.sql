SET search_path=ledger,public;
-- Synthetic reference factors, never apply to a statutory filing.
INSERT INTO emission_factors(org_id,edition,method,source_code,region,gas,numerator,denominator,
 value,valid_from,valid_to,gwp_version,source_citation,source_hash,published_on,uncertainty_pct)
SELECT o.id,edition,method,source,'VN',gas,num,den,
 CASE WHEN edition='TEST-v2' AND method='LOCATION' THEN 0.61 ELSE value END,
 '2020-01-01','2031-01-01','AR5','TEST_ONLY / synthetic / '||edition,
 sha256(convert_to(concat_ws('/',edition,source,gas,value,method),'utf8')),'2020-01-01',5
FROM organizations o CROSS JOIN (VALUES ('TEST-v1'),('TEST-v2')) editions(edition)
CROSS JOIN (VALUES
 ('GRID','LOCATION','CO2e','tCO2e','MWh',0.65),
 ('DO','DIRECT','CO2','kg','TJ',74000),
 ('DO','DIRECT','CH4','kg','TJ',3),
 ('DO','DIRECT','N2O','kg','TJ',0.6),
 ('FREIGHT','VALUE_CHAIN','CO2e','kgCO2e','tkm',0.09),
 ('R32','DIRECT','R32','kgCO2e','kg',677),
 ('R134A','DIRECT','R134A','kgCO2e','kg',1300),
 ('R410A','DIRECT','R410A','kgCO2e','kg',1924)
) AS f(source,method,gas,num,den,value);
