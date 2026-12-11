#include "ReservationService.hpp"
#include <cassert>
#include <stdexcept>

using namespace smart_parking;

Booking booking(const char* id, const char* slot, long long start, long long end) {
    Booking b; b.id = id; b.parking_slot_id = slot; b.customer_id = "customer";
    b.start_time = start; b.end_time = end; return b;
}
int main() {
    ParkingService parking;
    assert(parking.add({"A", true, false, 1, 100}));
    assert(parking.add({"B", true, false, 1, 100}));
    ReservationService service(parking);
    assert(service.create(booking("1", "A", 10, 20)));
    assert(!service.create(booking("2", "A", 15, 25)));
    assert(service.create(booking("3", "A", 20, 30)));
    assert(service.create(booking("4", "B", 15, 25)));
    assert(!service.create(booking("1", "B", 30, 40)));
    assert(!service.create(booking("5", "missing", 30, 40)));
    assert(!service.is_available("A", 12, 13));
    assert(service.cancel("1"));
    assert(service.create(booking("6", "A", 10, 20)));
    assert(service.complete("6"));
    assert(service.find("1")->status == BookingStatus::cancelled);
    assert(service.for_slot("A").size() == 3);
    assert(service.for_customer("customer").size() == 4);
    assert(service.active_or_upcoming(15).size() == 2);
    bool rejected = false;
    try { service.create(booking("7", "A", 20, 20)); } catch (const std::invalid_argument&) { rejected = true; }
    assert(rejected);
}
