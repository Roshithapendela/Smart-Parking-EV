import {price} from "./pricing.js";
import { accountTransaction } from "./engine.js";

// Each view reads a single committed version of the worker's projections.
// $1 is null only for administrators. Keep private intervals out of public bay status.
const layout = `
WITH floors AS (SELECT DISTINCT floor FROM parkvolt.parking_slots),
selected AS (
  SELECT coalesce(max(floor) FILTER (WHERE floor=$2),min(floor)) AS floor FROM floors
), current_reservations AS (
  SELECT DISTINCT slot FROM parkvolt.reservations
  WHERE status='active' AND start <= $3 AND "end" > $3
), spaces AS (
  SELECT p.*, r.slot IS NOT NULL AS reserved,
    CASE WHEN p.maintenance THEN 'Maintenance'
         WHEN s.slot IS NOT NULL THEN 'Charging'
         WHEN NOT p.available THEN 'Occupied'
         WHEN r.slot IS NOT NULL THEN 'Reserved'
         ELSE 'Available' END AS state
  FROM parkvolt.parking_slots p JOIN selected USING(floor)
  LEFT JOIN current_reservations r ON r.slot=p.id
  LEFT JOIN parkvolt.charging_sessions s ON s.slot=p.id AND s.status='active'
), totals AS (
  SELECT state,count(*) AS n FROM spaces GROUP BY state
), pages AS (
  SELECT greatest(1,ceil(sum(n)/12.0)::int) AS n FROM totals
), section AS (
  SELECT least($4::int,n-1) AS page,n AS pages FROM pages
), visible AS (
  SELECT * FROM spaces ORDER BY id COLLATE "C" LIMIT 12 OFFSET (SELECT page*12 FROM section)
)
SELECT (SELECT floor FROM selected) AS floor,
  ARRAY(SELECT floor FROM floors ORDER BY floor) AS floors,
  section.*,
  (SELECT jsonb_object_agg(state,n) FROM totals) AS counts,
  ARRAY(SELECT to_jsonb(v) || jsonb_build_object(
    'vehicle',(SELECT jsonb_build_object('colour',h.vehicle->>'colour','body_style',h.vehicle->>'body_style')
       FROM (
         SELECT 'charge' kind,id,customer FROM parkvolt.charging_sessions WHERE slot=v.id AND status='active'
         UNION ALL SELECT 'book',id,customer FROM parkvolt.reservations WHERE slot=v.id AND status='active' AND checked_in
       ) occupant JOIN parking_vehicle_history h ON h.kind=occupant.kind AND h.request_id=occupant.id
         AND h.owner::text=occupant.customer LIMIT 1),
    'stations',ARRAY(SELECT to_jsonb(c) FROM parkvolt.chargers c WHERE c.slot=v.id ORDER BY c.id),
    'reservations',ARRAY(SELECT jsonb_build_object('id',b.id,'start',b.start,'end',b."end")
        FROM parkvolt.reservations b WHERE b.slot=v.id AND b.status='active'
        AND b."end">$3 AND ($1::text IS NULL OR b.customer=$1) ORDER BY b.start)
    ) FROM visible v ORDER BY v.id COLLATE "C") AS bays
FROM section`;

// Hardware readiness is a point-in-time indication. Only C++ can allocate a request.
const ready = `WITH ready AS (
 SELECT c.*,p.floor FROM parkvolt.chargers c JOIN parkvolt.parking_slots p ON p.id=c.slot
 WHERE c.available AND NOT EXISTS (
 SELECT 1 FROM parkvolt.reservations b WHERE b.slot=c.slot AND b.status='active'
 AND b.start<=$2 AND b."end">$2)
), live AS (
 SELECT * FROM parkvolt.charging_sessions WHERE status='active' AND ($1::text IS NULL OR customer=$1)
)`;
const charging =
  ready +
  `
SELECT ARRAY(SELECT to_jsonb(l) || jsonb_build_object('vehicle',(SELECT h.vehicle FROM parking_vehicle_history h WHERE h.kind='charge' AND h.request_id=l.id AND h.owner::text=l.customer),'tariff',(SELECT jsonb_build_object('rate',b.rate,'tax',b.policy->'tax_bps','discount',b.policy->'discount_bps') FROM parking_bills b WHERE b.kind='charging' AND b.reference=l.id AND b.customer::text=l.customer AND b.status='active'),'station',to_jsonb(c),'floor',p.floor,'overdue',l."end"<=$2,'simulated',EXISTS(SELECT FROM parkvolt.simulated_requests m WHERE m.id=l.id AND m.customer=l.customer))
 FROM live l JOIN parkvolt.chargers c ON l.charger=c.id
 JOIN parkvolt.parking_slots p ON p.id=l.slot ORDER BY l.start DESC,l.id) AS sessions,
 ARRAY(SELECT to_jsonb(r) FROM ready r ORDER BY r.id) AS ready`;
const queue =
  ready +
  `
SELECT ARRAY(SELECT to_jsonb(q) || jsonb_build_object('matching',(
 SELECT count(*) FROM ready r WHERE r.connector=q.connector AND r.power>=q.power))
 FROM parkvolt.waiting_queue q WHERE ($1::text IS NULL OR q.customer=$1) ORDER BY q.position) AS requests,
 ARRAY(SELECT jsonb_build_object('id',id,'charger',charger,'slot',slot) FROM live) AS assigned`;

export function facilityView(user, view, q) {
  return accountTransaction(async (db) => {
    const owner = user.role === "ADMIN" ? null : user.id;
    const now = Math.floor(Date.now() / 1000);
    const {
      rows: [result],
    } =
      view === "layout"
        ? await db.query(layout, [owner, q.floor ?? null, now, q.page ?? 0])
        : await db.query(view === "queue" ? queue : charging, [owner, now]);
    if (view === "layout")
      result.counts = {
        Available: 0,
        Occupied: 0,
        Charging: 0,
        Reserved: 0,
        Maintenance: 0,
        ...result.counts,
      };
    if(view==="layout" && result.floor!=null){
      const config=(await db.query("SELECT positions,reverse_lane FROM parking_coordinates WHERE floor=$1 AND section=$2",[result.floor,result.page])).rows[0];
      if(config){
        result.reverse=config.reverse_lane;
        const order=config.positions;
        if(order.length===result.bays.length && result.bays.every(b=>order.includes(b.id)))
          result.bays.sort((a,b)=>order.indexOf(a.id)-order.indexOf(b.id));
      }
    }
    if(view==="charging")for(const s of result.sessions){
      const t=s.tariff;
      if(t)s.estimate=price(t.rate,Math.max(0,(s.simulated?Math.min(now,s.end):now)-s.start),t.tax,t.discount)[2];
    }
    return result;
  });
}
