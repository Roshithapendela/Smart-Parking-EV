#include "ParkingApplication.hpp"
#include <atomic>
#include <stdexcept>
#include <cassert>
#include <thread>
#include <vector>

using namespace smart_parking;

template <typename Operation>
void expect_invalid(Operation operation) {
    try { operation(); }
    catch (const std::invalid_argument&) { return; }
    assert(false && "expected invalid_argument");
}

int main() {
    ParkingApplication app;
    expect_invalid([&] { app.add_slot({"   ", true, true, 1, 100}); });
    assert(app.add_slot({"A", true, true, 1, 100}));
    assert(app.add_slot({"B", true, false, 1, 100}));
    assert(app.add_charger({"charger", "A", true, "CCS", 50}));
    expect_invalid([&] { app.add_charger({"bad", "A", true, "typo", 50}); });
    expect_invalid([&] { app.match_charger("ccs", 40, 100, 200); });
    assert(!app.remove_slot("A"));
    assert(app.match_charger("CCS", 40, 100, 200)->id == "charger");

    std::atomic<int> successful{0};
    std::vector<std::thread> workers;
    for (int i = 0; i < 12; ++i) {
        workers.emplace_back([&, i] {
            Booking booking;
            booking.id = "booking-" + std::to_string(i);
            booking.parking_slot_id = "B";
            booking.customer_id = "customer";
            booking.start_time = 100;
            booking.end_time = 200;
            if (app.create_reservation(booking)) ++successful;
        });
    }
    for (auto& worker : workers) worker.join();
    assert(successful == 1);
    assert(!app.remove_slot("B"));
    assert(!app.set_maintenance("B", true));
    workers.clear();
    successful = 0;
    for (int i = 0; i < 12; ++i) {
        workers.emplace_back([&, i] {
            if (app.allocate(std::to_string(i), "driver", "CCS", 40, 10, 100)) ++successful;
        });
    }
    for (auto& worker : workers) worker.join();
    assert(successful == 1);
    assert(!app.find_slot("A")->is_available);
    assert(!app.set_maintenance("A", true));
    assert(!app.remove_charger("charger"));
    assert(!app.match_charger("CCS", 40, 100, 200));
    Booking conflict;
    conflict.id = "overlap"; conflict.customer_id = "other"; conflict.parking_slot_id = "A";
    conflict.start_time = 999; conflict.end_time = 1010;
    assert(!app.create_reservation(conflict));
    Booking malformed = conflict;
    malformed.customer_id = " customer";
    expect_invalid([&] { app.create_reservation(malformed); });
    for (int i = 0; i < 12; ++i) {
        auto s = app.session(std::to_string(i));
        if (!s) continue;
        assert(s->start == 100 && s->expected_end == 1000 && s->customer_id == "driver");
        assert(app.release(s->id, BookingStatus::completed));
        assert(!app.release(s->id, BookingStatus::cancelled));
        assert(!app.allocate(s->id, "driver", "CCS", 40, 10, 100));
    }
    assert(app.find_slot("A")->is_available);
    assert(app.create_reservation(conflict));
    assert(!app.allocate("next", "driver", "CCS", 40, 10, 100));
    assert(app.allocate("next", "driver", "CCS", 40, 10, 1010));
    assert(app.release("next", BookingStatus::cancelled));
    assert(app.enqueue({"incompatible", "D", "CHAdeMO", 40, 10}));
    assert(app.enqueue({"first", "E", "CCS", 40, 10}));
    assert(app.enqueue({"second", "F", "CCS", 40, 10}));
    expect_invalid([&] { app.allocate("bad", "driver", "typo", 40, 10, 2000); });
    expect_invalid([&] { app.enqueue({"bad\nrequest", "driver", "CCS", 40, 10}); });
    assert(app.waiting().size() == 3 && !app.session("first"));
    assert(app.find_slot("A")->is_available && app.indexes_consistent());
    assert(!app.enqueue({"first", "E", "CCS", 40, 10}));
    assert(app.enqueue({"cancel", "G", "CCS", 40, 10}));
    assert(app.cancel_waiting("cancel"));
    assert(!app.cancel_waiting("cancel"));
    assert(app.process_waiting(2000) == 1);
    assert(app.session("first")->start == 2000);
    assert(!app.session("second"));
    assert(app.waiting().front().id == "incompatible");
    assert(app.process_waiting(2010) == 0);
    assert(app.release("first", BookingStatus::completed));
    assert(!app.allocate("new", "H", "CCS", 40, 10, 3000));
    assert(app.session("second")->start == 3000);
    assert(app.waiting().size() == 1);
    assert(app.release("second", BookingStatus::completed));
    assert(!app.set_maintenance("A", true));
    assert(app.cancel_reservation("overlap"));
    assert(app.set_maintenance("A", true));
    assert(app.find_slot("A")->under_maintenance);
    assert(!app.find_slot("A")->is_available);
    conflict.id = "during-maintenance";
    assert(!app.create_reservation(conflict));
    assert(!app.match_charger("CCS", 40, 5000, 5010));
    assert(app.enqueue({"maintenance-wait", "I", "CCS", 40, 10}));
    assert(app.process_waiting(5000) == 0);
    assert(app.indexes_consistent());
    assert(app.set_maintenance("A", false));
    assert(app.find_slot("A")->is_available);
    assert(app.process_waiting(5010) == 1);
    assert(app.release("maintenance-wait", BookingStatus::completed));
    assert(app.remove_charger("charger"));
    assert(app.indexes_consistent());
}
