#pragma once

#include "BTree.hpp"
#include "BPlusTree.hpp"
#include "Models.hpp"

#include <optional>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

namespace smart_parking {

class ParkingService {
public:
    ParkingService();
    bool add(const ParkingSlot& slot);
    std::optional<ParkingSlot> find(const std::string& id) const;
    bool update(const ParkingSlot& slot);
    bool set_availability(const std::string& id, bool available);
    bool remove(const std::string& id);
    std::vector<ParkingSlot> list() const;
    /** Checks that records and both indexes contain the same slots. */
    bool indexes_consistent() const;
    std::vector<ParkingSlot> search(std::optional<bool> available = std::nullopt,
                                    std::optional<int> floor = std::nullopt,
                                    std::optional<int> min_rate = std::nullopt,
                                    std::optional<int> max_rate = std::nullopt) const;

private:
    friend class ReservationService;
    friend struct BenchmarkFixture;  // Seed untimed records using the normal index builder.
    mutable std::recursive_mutex mutex_;
    std::unordered_map<std::string, Booking> bookings_;
    std::unique_ptr<BTree> ids_;
    std::unique_ptr<BPlusTree> availability_;
    std::unordered_map<std::string, ParkingSlot> records_;
    void rebuild_indexes();
    template<class Mutation> void mutate_indexes(Mutation mutation);
    static void validate(const ParkingSlot& slot);
    static std::string key(const ParkingSlot& slot);
};

}  // namespace smart_parking
