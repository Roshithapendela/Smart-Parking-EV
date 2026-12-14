#pragma once
#include "Models.hpp"

#include <stdexcept>
#include <string>
#include <string_view>

namespace smart_parking {

inline void require_id(std::string_view value) {
    if (value.empty() || value.front() == ' ' || value.back() == ' ')
        throw std::invalid_argument("ID cannot be empty or padded with spaces");
    for (unsigned char c : value) {
        if (c < 32 || c == 127) throw std::invalid_argument("ID contains a control character");
    }
}

inline void require_new_booking(const Booking& booking) {
    require_id(booking.id);
    require_id(booking.parking_slot_id);
    require_id(booking.customer_id);
    if (!booking.vehicle_id.empty()) require_id(booking.vehicle_id);
    if (booking.start_time >= booking.end_time || booking.status != BookingStatus::active)
        throw std::invalid_argument("new booking requires an increasing interval and active status");
}

inline void require_connector(std::string_view connector) {
    for (auto supported : {"CCS", "CCS1", "CCS2", "CHAdeMO", "Type1", "Type2", "NACS"}) {
        if (connector == supported) return;
    }
    throw std::invalid_argument("unsupported connector type");
}

}  // namespace smart_parking
