#pragma once

#include "Models.hpp"
#include "ParkingService.hpp"
#include <mutex>
#include <optional>
#include <unordered_map>
#include <vector>

namespace smart_parking {

class ReservationService {
public:
    explicit ReservationService(ParkingService& parking);
    /** True when this service observes the supplied parking instance. */
    bool uses_parking(const ParkingService& parking) const noexcept;
    bool create(const Booking& booking);
    std::optional<Booking> find(const std::string& id) const;
    bool check_in(const std::string& id, long long now);
    bool expire(const std::string& id, long long now);
    bool cancel(const std::string& id);
    bool complete(const std::string& id);
    /** Removes a slot only when this service has no booking history for it. */
    bool remove_unbooked_slot(const std::string& slot_id);
    bool is_available(const std::string& slot_id, long long start, long long end) const;
    std::vector<Booking> for_slot(const std::string& slot_id) const;
    std::vector<Booking> for_customer(const std::string& customer_id) const;
    std::vector<Booking> active_or_upcoming(long long now) const;
private:
    ParkingService& parking_;
    bool available_locked(const std::string& slot_id, long long start, long long end) const;
};

}  // namespace smart_parking
