#pragma once

#include <string>

namespace smart_parking {

/** A physical space in the parking facility. */
struct ParkingSlot {
    std::string id;
    bool is_available{true};
    bool supports_ev_charging{false};
    int floor{0};
    int hourly_rate_cents{0};
    bool under_maintenance{false};
};

/** A charger installed at, or associated with, a parking slot. */
struct Charger {
    std::string id;
    std::string parking_slot_id;
    bool is_available{true};
    std::string connector_type;
    double power_kw{0.0};
};

enum class BookingStatus { active, cancelled, completed, expired };

/** Times are Unix timestamps in seconds; intervals are [start, end). */
struct Booking {
    std::string id;
    std::string parking_slot_id;
    std::string vehicle_id;
    bool requires_charging{false};
    std::string customer_id;
    long long start_time{0};
    long long end_time{0};
    BookingStatus status{BookingStatus::active};
    bool checked_in{false};
};

}  // namespace smart_parking
