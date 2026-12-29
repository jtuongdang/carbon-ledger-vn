using System.Text.RegularExpressions;
public static class Management
{
    record Editor(string Login,string Password);
    record ActionRequest(string Action,string Reason,string? Password);
    record Equipment(string Code,string Title,string Kind,string Responsible);
    static void Owner(LedgerDb db){
        db.Allow("HSE_MANAGER");
        Require(Identity.Business(db.Org)&&db.User==Identity.Owner,"OWNER_REQUIRED",403);
    }
    static string Text(string? value,int max=140){
        Require(!string.IsNullOrWhiteSpace(value)&&value.Length<=max&&!value.Any(char.IsControl),"INVALID_INPUT");
        return value!.Trim();
    }
    public static void Routes(RouteGroupBuilder api){
        api.MapGet("/team",async(LedgerDb db)=>{
            Owner(db);
            return await db.Rows($"""
              select u.id,u.login,u.disabled,u.otp is not null paired from local_users u
              join memberships m on u.id=m.subject_id where m.role_code='EDITOR' and m.revoked_at is null order by login
              """);
        });
        api.MapPost("/team",async(Editor body,LedgerDb db)=>{
            Owner(db);
            var login=Text(body.Login,48).ToLowerInvariant();
            Require(Regex.IsMatch(login,"^[a-z][a-z0-9._-]{3,47}$"),"INVALID_OPERATOR");
            var hash=Identity.Password(login,body.Password);
            var id=(await db.One($"select invite_editor({db.User},{db.Org},{login},{hash}) id")).Id();
            await db.Audit("EDITOR_CREATE",id,"New editor",new{login});
            return Results.Json(new{id},statusCode:201);
        });
        api.MapPost("/team/{id:guid}",async(Guid id,ActionRequest body,LedgerDb db)=>{
            Owner(db);
            var reason=Text(body.Reason,300);
            var user=await db.One($"""
              select u.login from local_users u join memberships m on m.subject_id=u.id
              where u.id={id} and m.role_code='EDITOR' and m.revoked_at is null for update of u
              """);
            Require(body.Action is "DISABLE" or "ENABLE" or "RESET","INVALID_ACTION");
            if(body.Action=="RESET"){
                var hash=Identity.Password(user.Str("login"),body.Password);
                await db.Exec($"update local_users set otp=null,last_step=-1,password_hash={hash} where id={id}");
            }else await db.Exec($"update local_users set disabled={body.Action=="DISABLE"} where id={id}");
            await db.Exec($"delete from local_sessions where subject={id}");
            await db.Audit("EDITOR_"+body.Action,id,reason,new{user});
            return Results.Ok();
        });
        api.MapGet("/facilities/{id:guid}/equipment",async(Guid id,LedgerDb db)=>{
            await db.One($"select id from facilities where id={id}");
            return await db.Rows($"select id,code,title,kind,responsible,active from equipment where facility_id={id} order by code");
        });
        api.MapPost("/facilities/{id:guid}/equipment",async(Guid id,Equipment body,LedgerDb db)=>{
            Owner(db);
            await db.One($"select id from facilities where id={id}");
            Require(body.Kind is "AREA" or "METER" or "VEHICLE" or "MACHINE","INVALID_INPUT");
            var item=Guid.NewGuid();
            await db.Exec($"insert into equipment(org_id,facility_id,id,code,title,kind,responsible) values({db.Org},{id},{item},{Text(body.Code,32).ToUpperInvariant()},{Text(body.Title)},{body.Kind},{Text(body.Responsible)})");
            await db.Audit("EQUIPMENT_ADD",item,"Register",new{facility=id,body});
            return Results.Json(new{id=item},statusCode:201);
        });
        api.MapPost("/equipment/{id:guid}",async(Guid id,ActionRequest body,LedgerDb db)=>{
            Owner(db);
            Require(body.Action is "DISABLE" or "ENABLE","INVALID_ACTION");
            Require(await db.Exec($"update equipment set active={body.Action=="ENABLE"} where id={id}")==1,"NOT_FOUND",404);
            await db.Audit("EQUIPMENT_"+body.Action,id,Text(body.Reason,300),new{});
            return Results.Ok();
        });
    }
}
