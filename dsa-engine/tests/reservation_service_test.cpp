#include "ReservationService.hpp"
#include <cassert>
#include <stdexcept>
#include <atomic>
#include <thread>
#include <vector>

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
    assert(!service.create(booking("inside", "A", 12, 18)));
    assert(!service.create(booking("covers", "A", 5, 25)));
    assert(!service.remove_unbooked_slot("A"));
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

    // Competing requests must not both reserve the same interval.
    ReservationService concurrent(parking);
    std::atomic<int> successful{0};
    std::vector<std::thread> workers;
    for (int i = 0; i < 12; ++i) {
        workers.emplace_back([&, i] {
            Booking candidate = booking("temporary", "A", 100, 200);
            candidate.id = "concurrent-" + std::to_string(i);
            if ((i % 2 ? concurrent : service).create(candidate)) ++successful;
        });
    }
    for (auto& worker : workers) worker.join();
    assert(successful == 1);
    assert(concurrent.for_slot("A").size() == 4);
    assert(service.for_slot("A").size() == 4);
    assert(!parking.remove("A"));
    auto maintenance = *parking.find("A");
    maintenance.under_maintenance = true;
    maintenance.is_available = false;
    assert(!parking.update(maintenance));
    assert(parking.indexes_consistent());
    assert(parking.find("A")->is_available);
    assert(parking.add({"C", true, false, 2, 100}));
    assert(service.remove_unbooked_slot("C"));
    assert(!parking.find("C"));
    assert(!service.remove_unbooked_slot("missing"));
}
