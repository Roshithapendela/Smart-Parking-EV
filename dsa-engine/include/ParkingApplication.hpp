#pragma once

#include "ChargingService.hpp"
#include "ParkingService.hpp"
#include "ReservationService.hpp"
#include <mutex>
#include <list>

namespace smart_parking {

struct ChargingSession {
    std::string id, customer_id, charger_id, slot_id;
    long long start, expected_end;
    BookingStatus status{BookingStatus::active};
};

struct ChargingRequest {
    std::string id, customer_id, connector;
    double power_kw, energy_kwh;
};

/** In-memory application boundary. Services are owned and never exposed. */
class ParkingApplication {
public:
    ParkingApplication();
    ParkingApplication(const ParkingApplication&) = delete;
    ParkingApplication& operator=(const ParkingApplication&) = delete;

    bool add_slot(const ParkingSlot& slot);
    std::optional<ParkingSlot> find_slot(const std::string& id) const;
    bool remove_slot(const std::string& id);
    bool set_maintenance(const std::string& id, bool enabled);
    bool create_reservation(const Booking& booking);
    bool complete_reservation(const std::string& id);
    bool check_in(const std::string& id, long long now);
    bool expire_reservation(const std::string& id, long long now);
    bool cancel_reservation(const std::string& id);
    bool add_charger(const Charger& charger);
    bool remove_charger(const std::string& id);
    bool allocate(const std::string& id, const std::string& customer, const std::string& connector,
                  double power_kw, double energy_kwh, long long start);
    std::optional<ChargingSession> session(const std::string& id) const;
    bool release(const std::string& id, BookingStatus outcome);
    bool enqueue(const ChargingRequest& request);
    bool cancel_waiting(const std::string& id);
    std::vector<ChargingRequest> waiting() const;
    // Call after release or a change in availability. Times are Unix seconds.
    std::size_t process_waiting(long long now);
    std::optional<Charger> match_charger(const std::string& connector, double minimum_power_kw,
                                         long long start, long long end) const;
    std::vector<ParkingSlot> search_slots(std::optional<bool> available, std::optional<int> floor,
                                          std::optional<int> min_rate, std::optional<int> max_rate) const;
    bool edit_slot(const std::string& id, int floor, int rate, bool ev);
    bool set_available(const std::string& id, bool enabled);
    std::optional<Charger> find_charger(const std::string& id) const;
    bool edit_charger(const Charger& charger);
    std::optional<Booking> find_booking(const std::string& id) const;
    bool indexes_consistent() const;
    std::vector<ParkingSlot> slots() const;
    std::vector<Charger> chargers() const;
    std::vector<Booking> bookings() const;
    std::vector<ChargingSession> sessions() const;

private:
    mutable std::mutex mutex_;
    ParkingService parking_;
    ReservationService reservations_;
    ChargingService charging_;
    std::unordered_map<std::string, ChargingSession> sessions_;
    std::list<ChargingRequest> waiting_;
    bool pending_locked(const std::string& id) const;
    std::size_t dispatch_locked(long long now);
    bool allocate_locked(const ChargingRequest& request, long long start, long long duration);
};

}  // namespace smart_parking
