#include "ReservationService.hpp"
#include <stdexcept>

namespace smart_parking {

ReservationService::ReservationService(const ParkingService& parking) : parking_(parking) {}

bool ReservationService::available_locked(const std::string& slot_id, long long start, long long end) const {
    for (const auto& item : bookings_) {
        const auto& b = item.second;
        if (b.parking_slot_id == slot_id && b.status == BookingStatus::active &&
            b.start_time < end && b.end_time > start) return false;
    }
    return true;
}

bool ReservationService::create(const Booking& booking) {
    if (booking.id.empty() || booking.parking_slot_id.empty() || booking.customer_id.empty() ||
        booking.start_time >= booking.end_time || booking.status != BookingStatus::active)
        throw std::invalid_argument("invalid reservation");
    std::lock_guard<std::mutex> lock(mutex_);
    if (!parking_.find(booking.parking_slot_id) || bookings_.count(booking.id) ||
        !available_locked(booking.parking_slot_id, booking.start_time, booking.end_time)) return false;
    bookings_.emplace(booking.id, booking);
    return true;
}

std::optional<Booking> ReservationService::find(const std::string& id) const {
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = bookings_.find(id);
    return it == bookings_.end() ? std::nullopt : std::optional<Booking>(it->second);
}

bool ReservationService::cancel(const std::string& id) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = bookings_.find(id);
    if (it == bookings_.end() || it->second.status != BookingStatus::active) return false;
    it->second.status = BookingStatus::cancelled;
    return true;
}

bool ReservationService::complete(const std::string& id) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = bookings_.find(id);
    if (it == bookings_.end() || it->second.status != BookingStatus::active) return false;
    it->second.status = BookingStatus::completed;
    return true;
}

bool ReservationService::is_available(const std::string& id, long long start, long long end) const {
    if (id.empty() || start >= end) throw std::invalid_argument("invalid interval or slot ID");
    std::lock_guard<std::mutex> lock(mutex_);
    return parking_.find(id).has_value() && available_locked(id, start, end);
}

std::vector<Booking> ReservationService::for_slot(const std::string& id) const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<Booking> result;
    for (const auto& item : bookings_) if (item.second.parking_slot_id == id) result.push_back(item.second);
    return result;
}
std::vector<Booking> ReservationService::for_customer(const std::string& id) const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<Booking> result;
    for (const auto& item : bookings_) if (item.second.customer_id == id) result.push_back(item.second);
    return result;
}
std::vector<Booking> ReservationService::active_or_upcoming(long long now) const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<Booking> result;
    for (const auto& item : bookings_) if (item.second.status == BookingStatus::active && item.second.end_time > now) result.push_back(item.second);
    return result;
}
}  // namespace smart_parking
