#pragma once

#include <string>

namespace smart_parking {

/** A physical space in the parking facility. */
struct ParkingSlot {
    std::string id;
    bool is_available{true};
    bool supports_ev_charging{false};
};

/** A charger installed at, or associated with, a parking slot. */
struct Charger {
    std::string id;
    std::string parking_slot_id;
    bool is_available{true};
};

/** A lightweight reservation record; timing policy will be added later. */
struct Booking {
    std::string id;
    std::string parking_slot_id;
    std::string vehicle_id;
    bool requires_charging{false};
};

}  // namespace smart_parking
