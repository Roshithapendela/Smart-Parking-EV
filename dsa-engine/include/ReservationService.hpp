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
    explicit ReservationService(const ParkingService& parking);
    bool create(const Booking& booking);
    std::optional<Booking> find(const std::string& id) const;
    bool cancel(const std::string& id);
    bool complete(const std::string& id);
    bool is_available(const std::string& slot_id, long long start, long long end) const;
    std::vector<Booking> for_slot(const std::string& slot_id) const;
    std::vector<Booking> for_customer(const std::string& customer_id) const;
    std::vector<Booking> active_or_upcoming(long long now) const;
private:
    const ParkingService& parking_;
    mutable std::mutex mutex_;
    std::unordered_map<std::string, Booking> bookings_;
    bool available_locked(const std::string& slot_id, long long start, long long end) const;
};

}  // namespace smart_parking
