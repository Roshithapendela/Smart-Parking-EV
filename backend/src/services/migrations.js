import {readFileSync} from "node:fs";

const migrations=["001_accounts.sql","002_facility.sql","003_lifecycle.sql","004_members.sql","005_notification_email.sql","006_visits.sql","007_billing.sql","008_default_vehicle.sql"].map(file=>
  readFileSync(new URL("../../database/migrations/"+file,import.meta.url),"utf8"));

export async function applyMigrations(db){
  if(process.env.DATABASE_URL)await db.query("SELECT pg_advisory_xact_lock(58792134)");
  await db.query("CREATE TABLE IF NOT EXISTS parking_migrations(version integer PRIMARY KEY)");
  const {rows}=await db.query("SELECT version FROM parking_migrations");
  for(const [index,sql] of migrations.entries()){
    const version=index+1;
    if(rows.some(row=>row.version===version))continue;
    if(db.exec)await db.exec(sql);
    else await db.query(sql);
    await db.query("INSERT INTO parking_migrations VALUES($1)",[version]);
  }
}
