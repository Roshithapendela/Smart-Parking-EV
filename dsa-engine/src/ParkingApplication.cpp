#include "ParkingApplication.hpp"
#include "InputValidation.hpp"
#include <stdexcept>
#include <cmath>
#include <limits>
#include <algorithm>

namespace smart_parking {

ParkingApplication::ParkingApplication() : reservations_(parking_), charging_(parking_) {}

bool ParkingApplication::add_slot(const ParkingSlot& slot) {
    std::lock_guard<std::mutex> lock(mutex_);
    return parking_.add(slot);
}

std::optional<ParkingSlot> ParkingApplication::find_slot(const std::string& id) const {
    std::lock_guard<std::mutex> lock(mutex_);
    return parking_.find(id);
}

bool ParkingApplication::remove_slot(const std::string& id) {
    std::lock_guard<std::mutex> lock(mutex_);
    // Preserve referential integrity even for inactive chargers.
    for (const auto& charger : charging_.list()) {
        if (charger.parking_slot_id == id) return false;
    }
    return reservations_.remove_unbooked_slot(id);
}

bool ParkingApplication::set_maintenance(const std::string& id, bool enabled) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto slot = parking_.find(id);
    if (!slot) return false;
    if (slot->under_maintenance == enabled) return true;
    if (enabled) {
        // An active session (or another occupant) already owns an unavailable slot.
        if (!slot->is_available) return false;
        for (const auto& booking : reservations_.for_slot(id)) {
            if (booking.status == BookingStatus::active) return false;
        }
    }
    slot->under_maintenance = enabled;
    slot->is_available = !enabled;
    return parking_.update(*slot);
}

bool ParkingApplication::create_reservation(const Booking& booking) {
    require_new_booking(booking);
    std::lock_guard<std::mutex> lock(mutex_);
    for (const auto& entry : sessions_) {
        const auto& s = entry.second;
        if (s.status == BookingStatus::active && s.slot_id == booking.parking_slot_id &&
            s.start < booking.end_time && s.expected_end > booking.start_time) return false;
    }
    return reservations_.create(booking);
}

bool ParkingApplication::check_in(const std::string& id, long long now) {
    std::lock_guard<std::mutex> lock(mutex_);
    return reservations_.check_in(id, now);
}

bool ParkingApplication::expire_reservation(const std::string& id, long long now) {
    std::lock_guard<std::mutex> lock(mutex_);
    return reservations_.expire(id, now);
}

bool ParkingApplication::complete_reservation(const std::string& id) {
    std::lock_guard<std::mutex> lock(mutex_);
    return reservations_.complete(id);
}

bool ParkingApplication::cancel_reservation(const std::string& id) {
    std::lock_guard<std::mutex> lock(mutex_);
    return reservations_.cancel(id);
}

bool ParkingApplication::add_charger(const Charger& charger) {
    std::lock_guard<std::mutex> lock(mutex_);
    return charging_.add(charger);
}

std::optional<Charger> ParkingApplication::match_charger(const std::string& connector,
        double minimum_power_kw, long long start, long long end) const {
    std::lock_guard<std::mutex> lock(mutex_);
    return charging_.match_for_interval(connector, minimum_power_kw, start, end, reservations_);
}

std::vector<ParkingSlot> ParkingApplication::search_slots(std::optional<bool> available,
        std::optional<int> floor, std::optional<int> min_rate, std::optional<int> max_rate) const {
    std::lock_guard<std::mutex> lock(mutex_);
    return parking_.search(available, floor, min_rate, max_rate);
}

bool ParkingApplication::edit_slot(const std::string& id, int floor, int rate, bool ev) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto slot = parking_.find(id);
    if (!slot) return false;
    if (!ev && slot->supports_ev_charging) {
        for (const auto& charger : charging_.list())
            if (charger.parking_slot_id == id) return false;
        for (const auto& booking : reservations_.for_slot(id))
            if (booking.requires_charging && booking.status == BookingStatus::active) return false;
    }
    slot->floor = floor;
    slot->hourly_rate_cents = rate;
    slot->supports_ev_charging = ev;
    return parking_.update(*slot);
}

bool ParkingApplication::set_available(const std::string& id, bool enabled) {
    std::lock_guard<std::mutex> lock(mutex_);
    auto slot = parking_.find(id);
    if (!slot || slot->under_maintenance) return false;
    for (const auto& item : sessions_)
        if (item.second.slot_id == id && item.second.status == BookingStatus::active) return false;
    for (const auto& b : reservations_.for_slot(id))
        if (b.status == BookingStatus::active && b.checked_in) return false;
    return parking_.set_availability(id, enabled);
}

std::optional<Charger> ParkingApplication::find_charger(const std::string& id) const {
    std::lock_guard<std::mutex> lock(mutex_);
    return charging_.find(id);
}

bool ParkingApplication::edit_charger(const Charger& charger) {
    std::lock_guard<std::mutex> lock(mutex_);
    for (const auto& item : sessions_)
        if (item.second.charger_id == charger.id && item.second.status == BookingStatus::active) return false;
    return charging_.update(charger);
}

std::optional<Booking> ParkingApplication::find_booking(const std::string& id) const {
    std::lock_guard<std::mutex> lock(mutex_);
    return reservations_.find(id);
}

bool ParkingApplication::indexes_consistent() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return parking_.indexes_consistent();
}

std::vector<ParkingSlot> ParkingApplication::slots() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return parking_.list();
}

std::vector<Charger> ParkingApplication::chargers() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return charging_.list();
}

std::vector<Booking> ParkingApplication::bookings() const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<Booking> result;
    for (const auto& slot : parking_.list()) {
        auto rows = reservations_.for_slot(slot.id);
        result.insert(result.end(), rows.begin(), rows.end());
    }
    return result;
}

std::vector<ChargingSession> ParkingApplication::sessions() const {
    std::lock_guard<std::mutex> lock(mutex_);
    std::vector<ChargingSession> result;
    for (const auto& entry : sessions_) result.push_back(entry.second);
    return result;
}

static long long duration_seconds(const ChargingRequest& request) {
    require_id(request.id);
    require_id(request.customer_id);
    require_connector(request.connector);
    if (request.energy_kwh <= 0)
        throw std::invalid_argument("invalid charging request");
    // Immediate session: vehicle draw is capped at the requested power.
    const double seconds = std::ceil(ChargingService::charging_duration(request.energy_kwh, request.power_kw) * 3600);
    if (seconds < 1 || seconds >= std::ldexp(1.0, std::numeric_limits<long long>::digits))
        throw std::invalid_argument("charging duration outside timestamp range");
    return static_cast<long long>(seconds);
}

bool ParkingApplication::allocate(const std::string& id, const std::string& customer,
        const std::string& connector, double power_kw, double energy_kwh, long long start) {
    ChargingRequest request{id, customer, connector, power_kw, energy_kwh};
    const auto duration = duration_seconds(request);
    if (start < 0 || start > std::numeric_limits<long long>::max() - duration)
        throw std::invalid_argument("charging end outside timestamp range");
    std::lock_guard<std::mutex> lock(mutex_);
    if (sessions_.count(id) || pending_locked(id)) return false;
    dispatch_locked(start);
    return allocate_locked(request, start, duration);
}

bool ParkingApplication::allocate_locked(const ChargingRequest& request, long long start, long long duration) {
    const auto end = start + duration;
    const auto charger = charging_.match_for_interval(request.connector, request.power_kw, start, end, reservations_);
    if (!charger) return false;
    auto inserted = sessions_.emplace(request.id, ChargingSession{request.id, request.customer_id, charger->id,
                                                        charger->parking_slot_id, start, end});
    try {
        if (parking_.set_availability(charger->parking_slot_id, false)) return true;
    } catch (...) {
        sessions_.erase(inserted.first);
        throw;
    }
    sessions_.erase(inserted.first);
    return false;
}

bool ParkingApplication::pending_locked(const std::string& id) const {
    return std::any_of(waiting_.begin(), waiting_.end(), [&](const auto& r) { return r.id == id; });
}

bool ParkingApplication::enqueue(const ChargingRequest& request) {
    duration_seconds(request);
    std::lock_guard<std::mutex> lock(mutex_);
    if (sessions_.count(request.id) || pending_locked(request.id)) return false;
    waiting_.push_back(request);
    return true;
}

bool ParkingApplication::cancel_waiting(const std::string& id) {
    require_id(id);
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = std::find_if(waiting_.begin(), waiting_.end(), [&](const auto& r) { return r.id == id; });
    if (it == waiting_.end()) return false;
    waiting_.erase(it);
    return true;
}

std::vector<ChargingRequest> ParkingApplication::waiting() const {
    std::lock_guard<std::mutex> lock(mutex_);
    return {waiting_.begin(), waiting_.end()};
}

std::size_t ParkingApplication::dispatch_locked(long long now) {
    std::size_t assigned = 0;
    for (auto it = waiting_.begin(); it != waiting_.end();) {
        const auto duration = duration_seconds(*it);
        if (now <= std::numeric_limits<long long>::max() - duration && allocate_locked(*it, now, duration)) {
            it = waiting_.erase(it);
            ++assigned;
        } else {
            ++it;
        }
    }
    return assigned;
}

std::size_t ParkingApplication::process_waiting(long long now) {
    if (now < 0) throw std::invalid_argument("invalid dispatch time");
    std::lock_guard<std::mutex> lock(mutex_);
    return dispatch_locked(now);
}

std::optional<ChargingSession> ParkingApplication::session(const std::string& id) const {
    require_id(id);
    std::lock_guard<std::mutex> lock(mutex_);
    const auto it = sessions_.find(id);
    if (it == sessions_.end()) return std::nullopt;
    return it->second;
}

bool ParkingApplication::release(const std::string& id, BookingStatus outcome) {
    require_id(id);
    if (outcome != BookingStatus::completed && outcome != BookingStatus::cancelled)
        throw std::invalid_argument("invalid charging release status");
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = sessions_.find(id);
    if (it == sessions_.end() || it->second.status != BookingStatus::active) return false;
    if (!parking_.set_availability(it->second.slot_id, true)) return false;
    it->second.status = outcome;
    return true;
}

bool ParkingApplication::remove_charger(const std::string& id) {
    std::lock_guard<std::mutex> lock(mutex_);
    for (const auto& entry : sessions_)
        if (entry.second.charger_id == id && entry.second.status == BookingStatus::active) return false;
    return charging_.remove(id);
}

}  // namespace smart_parking
