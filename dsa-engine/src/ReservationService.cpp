#include "ReservationService.hpp"
#include "InputValidation.hpp"
#include <stdexcept>

namespace smart_parking {

ReservationService::ReservationService(ParkingService& parking) : parking_(parking) {}

bool ReservationService::uses_parking(const ParkingService& parking) const noexcept {
    return &parking_ == &parking;
}

bool ReservationService::available_locked(const std::string& slot_id, long long start, long long end) const {
    for (const auto& item : parking_.bookings_) {
        const auto& b = item.second;
        if (b.parking_slot_id == slot_id && b.status == BookingStatus::active &&
            b.start_time < end && b.end_time > start) return false;
    }
    return true;
}

bool ReservationService::create(const Booking& booking) {
    require_new_booking(booking);
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    const auto slot = parking_.find(booking.parking_slot_id);
    if (!slot || slot->under_maintenance || parking_.bookings_.count(booking.id) ||
        !available_locked(booking.parking_slot_id, booking.start_time, booking.end_time)) return false;
    parking_.bookings_.emplace(booking.id, booking);
    return true;
}

std::optional<Booking> ReservationService::find(const std::string& id) const {
    require_id(id);
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    auto it = parking_.bookings_.find(id);
    return it == parking_.bookings_.end() ? std::nullopt : std::optional<Booking>(it->second);
}

bool ReservationService::check_in(const std::string& id, long long now) {
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    auto it = parking_.bookings_.find(id);
    if (it == parking_.bookings_.end()) return false;
    auto& b = it->second;
    if (b.status != BookingStatus::active || b.checked_in || now < b.start_time || now >= b.end_time) return false;
    const auto slot = parking_.find(b.parking_slot_id);
    if (!slot || !slot->is_available || slot->under_maintenance ||
        !parking_.set_availability(b.parking_slot_id, false)) return false;
    b.checked_in = true;
    return true;
}

bool ReservationService::expire(const std::string& id, long long now) {
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    auto it = parking_.bookings_.find(id);
    if (it == parking_.bookings_.end() || it->second.status != BookingStatus::active ||
        it->second.checked_in || now < it->second.end_time) return false;
    it->second.status = BookingStatus::expired;
    return true;
}

bool ReservationService::cancel(const std::string& id) {
    require_id(id);
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    auto it = parking_.bookings_.find(id);
    if (it == parking_.bookings_.end() || it->second.status != BookingStatus::active) return false;
    if (it->second.checked_in) return false;
    it->second.status = BookingStatus::cancelled;
    return true;
}

bool ReservationService::complete(const std::string& id) {
    require_id(id);
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    auto it = parking_.bookings_.find(id);
    if (it == parking_.bookings_.end() || it->second.status != BookingStatus::active) return false;
    // Only a successful check-in owns physical occupancy. Interval holds are separate.
    if (it->second.checked_in && !parking_.set_availability(it->second.parking_slot_id, true)) return false;
    it->second.status = BookingStatus::completed;
    return true;
}

bool ReservationService::remove_unbooked_slot(const std::string& slot_id) {
    if (slot_id.empty()) throw std::invalid_argument("slot ID cannot be empty");
    return parking_.remove(slot_id);
}

bool ReservationService::is_available(const std::string& id, long long start, long long end) const {
    if (id.empty() || start >= end) throw std::invalid_argument("invalid interval or slot ID");
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    const auto slot = parking_.find(id);
    return slot && !slot->under_maintenance && available_locked(id, start, end);
}

std::vector<Booking> ReservationService::for_slot(const std::string& id) const {
    require_id(id);
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    std::vector<Booking> result;
    for (const auto& item : parking_.bookings_) if (item.second.parking_slot_id == id) result.push_back(item.second);
    return result;
}
std::vector<Booking> ReservationService::for_customer(const std::string& id) const {
    require_id(id);
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    std::vector<Booking> result;
    for (const auto& item : parking_.bookings_) if (item.second.customer_id == id) result.push_back(item.second);
    return result;
}
std::vector<Booking> ReservationService::active_or_upcoming(long long now) const {
    std::lock_guard<std::recursive_mutex> lock(parking_.mutex_);
    std::vector<Booking> result;
    for (const auto& item : parking_.bookings_) if (item.second.status == BookingStatus::active && item.second.end_time > now) result.push_back(item.second);
    return result;
}
}  // namespace smart_parking
