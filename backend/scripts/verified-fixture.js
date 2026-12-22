import {accountTransaction} from '../src/services/engine.js'
export async function verifiedFixture(){
 if(process.env.DATABASE_URL||!process.env.PARKING_DATA_DIR)throw Error("Use isolated fixtures only")
 await accountTransaction(db=>db.query("UPDATE parking_users SET verified_at=now() WHERE role='CUSTOMER' AND verified_at IS NULL AND (email LIKE '%@example.%' OR email LIKE '%@parkvolt.example')"))
}
