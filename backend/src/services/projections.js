// Only internal table and column names enter SQL. Values are always bound.
const columns={
  parking_slots:["floor","rate","available","ev","maintenance"],
  chargers:["slot","connector","power","enabled","available"],
  reservations:["slot","customer","start","end","status","checked_in"],
  charging_sessions:["customer","charger","slot","start","end","status"]
};

async function upsert(db,table,row){
  const updates=columns[table].map(k=>'"'+k+'"=excluded."'+k+'"').join(",");
  await db.query("INSERT INTO parkvolt."+table+" SELECT * FROM jsonb_populate_record(NULL::parkvolt."+table+",$1::jsonb) ON CONFLICT(id) DO UPDATE SET "+updates,[JSON.stringify(row)]);
}

async function syncSlot(db,id,read){
  const {slots}=await read("getSlot",[id]);
  const slot=slots[0];
  await upsert(db,"parking_slots",slot);
  await db.query("UPDATE parkvolt.chargers SET available=enabled AND $2 WHERE slot=$1 AND available IS DISTINCT FROM (enabled AND $2)",[id,slot.available&&slot.ev]);
}

export async function project(db,op,args,read,changes){
  const id=args[0];
  switch(op){
    case "slot": case "editSlot": case "availability": case "maintenance":
      return syncSlot(db,id,read);
    case "removeSlot":
      return db.query("DELETE FROM parkvolt.parking_slots WHERE id=$1",[id]);
    case "charger": case "editCharger": case "chargerStatus":
      return upsert(db,"chargers",(await read("getCharger",[id])).chargers[0]);
    case "removeCharger":
      return db.query("DELETE FROM parkvolt.chargers WHERE id=$1",[id]);
    case "book": case "checkIn": case "expireBooking": case "completeBooking": case "cancelBooking":{
      const booking=(await read("getBooking",[id])).bookings[0];
      await upsert(db,"reservations",booking);
      if(booking.checked_in)await syncSlot(db,booking.slot,read);
      return;
    }
    case "enqueue":
      return db.query("INSERT INTO parkvolt.waiting_queue(id,customer,connector,power,energy,position) SELECT $1,$2,$3,$4,$5,COALESCE(max(position),0)+1 FROM parkvolt.waiting_queue",args);
    case "cancelWait":
      await db.query("DELETE FROM parkvolt.waiting_queue WHERE id=$1",[id]);
      break;
    case "allocate": case "dispatch": case "release":{
      const assigned=[];
      for(const session of changes.sessions){
        await upsert(db,"charging_sessions",session);
        await syncSlot(db,session.slot,read);
        if(op==="dispatch" || (op==="allocate" && session.id!==id))assigned.push(session.id);
      }
      if(!assigned.length)return;
      await db.query("DELETE FROM parkvolt.waiting_queue WHERE id=ANY($1::text[])",[assigned]);
      break;
    }
    default:throw Error("Unknown projection operation");
  }
  // Move survivors into free positions in ascending order to preserve UNIQUE(position).
  const {rows}=await db.query("SELECT id,position FROM parkvolt.waiting_queue ORDER BY position");
  for(const [i,row] of rows.entries()){
    if(row.position!==i+1)await db.query("UPDATE parkvolt.waiting_queue SET position=$1 WHERE id=$2",[i+1,row.id]);
  }
}
