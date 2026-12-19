#include "ParkingService.hpp"
#include "InputValidation.hpp"

#include <iomanip>
#include <sstream>
#include <stdexcept>
#include <unordered_set>

namespace smart_parking {

ParkingService::ParkingService() : ids_(std::make_unique<BTree>(3)),
    availability_(std::make_unique<BPlusTree>(4)) {}

void ParkingService::rebuild_indexes() {
    auto ids = std::make_unique<BTree>(3);
    auto availability = std::make_unique<BPlusTree>(4);
    for (const auto& entry : records_) {
        ids->insert(entry.first);
        if (!availability->insert(key(entry.second), entry.first))
            throw std::logic_error("duplicate availability index key");
    }
    ids_.swap(ids);
    availability_.swap(availability);
}

// Keep records unchanged until both indexes have accepted the mutation.
// An unrecoverable worker exits so Express can replay the committed journal.
template<class Mutation>
void ParkingService::mutate_indexes(Mutation mutation) {
    try {
        mutation();
    } catch (const std::bad_alloc&) {
        // A partially split raw-pointer node may no longer be safe to traverse.
        std::terminate();
    } catch (...) {
        try { rebuild_indexes(); } catch (...) { std::terminate(); }
        throw;
    }
}

void ParkingService::validate(const ParkingSlot& slot) {
    require_id(slot.id);
    if (slot.under_maintenance && slot.is_available)
        throw std::invalid_argument("a slot under maintenance cannot be available");
    if (slot.id.empty() || slot.floor < 0 || slot.hourly_rate_cents < 0)
        throw std::invalid_argument("slot ID must be nonempty; floor and rate must be nonnegative");
}

std::string ParkingService::key(const ParkingSlot& slot) {
    std::ostringstream out;
    out << (slot.is_available ? '1' : '0') << '|'
        << std::setw(10) << std::setfill('0') << slot.floor << '|'
        << std::setw(10) << slot.hourly_rate_cents << '|' << slot.id;
    return out.str();
}

bool ParkingService::add(const ParkingSlot& slot) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    validate(slot);
    if (find(slot.id)) return false;
    const auto composite = key(slot);
    mutate_indexes([&] {
        ids_->insert(slot.id);
        if (!ids_->search(slot.id) || !availability_->insert(composite, slot.id))
            throw std::logic_error("slot index insertion failed");
        if (!records_.emplace(slot.id, slot).second)
            throw std::logic_error("duplicate slot record");
    });
    return true;
}

std::optional<ParkingSlot> ParkingService::find(const std::string& id) const {
    require_id(id);
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    const bool indexed = ids_->search(id);
    auto record = records_.find(id);
    if (indexed != (record != records_.end()))
        throw std::logic_error("parking ID index is inconsistent");
    if (!indexed) return std::nullopt;
    return record->second;
}

bool ParkingService::update(const ParkingSlot& slot) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    validate(slot);
    auto existing = find(slot.id);
    if (!existing) return false;
    if (slot.under_maintenance && !existing->under_maintenance) {
        if (!existing->is_available) return false;
        for (const auto& entry : bookings_) {
            if (entry.second.parking_slot_id == slot.id && entry.second.status == BookingStatus::active) return false;
        }
    }
    const auto old_key = key(*existing);
    const auto new_key = key(slot);
    ParkingSlot replacement = slot;
    auto& record = records_.at(slot.id);
    if (old_key != new_key) {
        mutate_indexes([&] {
            if (!availability_->search(old_key)) throw std::logic_error("missing availability key");
            availability_->remove(old_key);
            if (availability_->search(old_key) || !availability_->insert(new_key,slot.id))
                throw std::logic_error("availability key replacement failed");
        });
    }
    std::swap(record, replacement);
    return true;
}

bool ParkingService::set_availability(const std::string& id, bool available) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    auto slot = find(id);
    if (!slot) return false;
    slot->is_available = available;
    return update(*slot);
}

bool ParkingService::remove(const std::string& id) {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    auto slot = find(id);
    if (!slot) return false;
    for (const auto& entry : bookings_) {
        if (entry.second.parking_slot_id == id) return false;
    }
    const auto composite = key(*slot);
    mutate_indexes([&] {
        if (!availability_->search(composite)) throw std::logic_error("missing availability key");
        ids_->remove(id);
        availability_->remove(composite);
        if (ids_->search(id) || availability_->search(composite))
            throw std::logic_error("slot index deletion failed");
    });
    records_.erase(id);
    return true;
}

std::vector<ParkingSlot> ParkingService::list() const {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    std::vector<ParkingSlot> result;
    result.reserve(records_.size());
    for (const auto& id : ids_->traverse()) result.push_back(records_.at(id));
    return result;
}

bool ParkingService::indexes_consistent() const {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    const auto indexed_ids = ids_->traverse();
    if (indexed_ids.size() != records_.size()) return false;
    for (const auto& id : indexed_ids) {
        const auto record = records_.find(id);
        if (record == records_.end() || !availability_->search(key(record->second))) return false;
    }

    const auto availability_ids = availability_->range_query("", "2");
    if (availability_ids.size() != records_.size()) return false;
    std::unordered_set<std::string> seen;
    for (const auto& id : availability_ids) {
        if (!records_.count(id) || !seen.insert(id).second) return false;
    }
    return true;
}

std::vector<ParkingSlot> ParkingService::search(std::optional<bool> available,
        std::optional<int> floor, std::optional<int> min_rate, std::optional<int> max_rate) const {
    std::lock_guard<std::recursive_mutex> lock(mutex_);
    if ((floor && *floor < 0) || (min_rate && *min_rate < 0) ||
        (max_rate && *max_rate < 0) || (min_rate && max_rate && *min_rate > *max_rate))
        throw std::invalid_argument("invalid floor or rate range");
    std::string prefix = available ? (*available ? "1|" : "0|") : "";
    if (available && floor) {
        std::ostringstream floor_prefix;
        floor_prefix << prefix << std::setw(10) << std::setfill('0') << *floor << '|';
        prefix = floor_prefix.str();
    }
    // The successor of the final '|' bounds every key with this prefix,
    // regardless of the bytes in the slot ID.
    std::string upper = "2";
    if (!prefix.empty()) {
        upper = prefix;
        ++upper.back();
    }
    const auto ids = availability_->range_query(prefix, upper);
    std::vector<ParkingSlot> result;
    // The range already identifies candidate IDs. The lock keeps records stable.
    for (const auto& id : ids) {
        const auto& slot = records_.at(id);
        if (available && slot.is_available != *available) throw std::logic_error("stale availability index");
        if ((!floor || slot.floor == *floor) && (!min_rate || slot.hourly_rate_cents >= *min_rate) &&
            (!max_rate || slot.hourly_rate_cents <= *max_rate)) result.push_back(slot);
    }
    return result;
}

}  // namespace smart_parking
