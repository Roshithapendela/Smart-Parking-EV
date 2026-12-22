// Only reserved fixture identities qualify. Existing garages are never changed.
const models = [
  ["Tata","Nexon EV","Blue","Electric","CCS2","SUV"],
  ["Honda","City","White","Petrol","","Sedan"],
  ["Mahindra","XUV700","Silver","Diesel","","SUV"],
  ["Toyota","Camry","Black","Hybrid","","Sedan"],
  ["Nissan","Leaf","Red","Electric","CHAdeMO","Hatchback"],
  ["Hyundai","Ioniq 5","Green","Electric","CCS","SUV"]
];
export async function seedGarages(db,users,apply=false) {
  const records=users.map(({id,email},i)=>{
    if(!/^pv10\.driver\d+@example\.com$/.test(email))throw Error("Invalid fixture email");
    const [brand,model,colour,fuel,connector,body_style]=models[(i+5)%models.length];
    return {id,email,registration:"PVTEST"+(1000+i),brand,model,colour,fuel,connector,body_style};
  });
  const candidates=`SELECT gen_random_uuid(),u.id,x.registration,x.brand,x.model,x.colour,x.fuel,x.connector,x.body_style,true
    FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,email text,registration text,brand text,model text,colour text,fuel text,connector text,body_style text)
    JOIN parking_users u ON u.id=x.id AND u.email=x.email
    WHERE u.role='CUSTOMER' AND u.status='ACTIVE'
    AND NOT EXISTS(SELECT FROM parking_vehicles v WHERE v.owner=u.id)`;
  if(!apply)return Number((await db.query("SELECT count(*) n FROM ("+candidates+") AS plan",[JSON.stringify(records)])).rows[0].n);
  const inserted=await db.query(`INSERT INTO parking_vehicles
    (id,owner,registration,brand,model,colour,fuel,connector,body_style,is_default)
    ${candidates} ON CONFLICT DO NOTHING RETURNING id`,[JSON.stringify(records)]);
  return inserted.rows.length;
}
