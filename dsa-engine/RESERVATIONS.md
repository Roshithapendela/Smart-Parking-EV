# Reservations

Bookings use Unix timestamps in seconds and half-open intervals `[start, end)`.
An active booking conflicts when its start is before the requested end and its
end is after the requested start. Adjacent bookings do not conflict. Cancelled
and completed bookings do not block new requests. A future booking does not
change the parking slot's availability flag.

Each ParkingService owns the facility's booking history and a recursive mutex.
ReservationService instances reference that facility and share its history. Booking
creation locks the facility across lookup, conflict checking and insertion.
Parking operations acquire the same mutex, including when a service calls another
parking method on the same thread. Slot deletion preserves all booking history.
Entering maintenance requires a free slot with no active booking.

ParkingApplication acquires its coordinator lock before the facility lock during
operations involving chargers and sessions. Facility methods never acquire the
coordinator lock. Independent facilities have independent state.
