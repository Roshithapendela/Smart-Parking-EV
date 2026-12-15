#include <random>
#include <algorithm>
#include "BPlusTree.hpp"

#include <cassert>
#include <iostream>
#include <map>
#include <string>
#include <vector>

namespace {

std::string key(int number) {
    return "P-" + std::string(number < 10 ? "00" : number < 100 ? "0" : "") +
           std::to_string(number);
}

std::string value(const std::string& entry_key) { return "slot:" + entry_key; }

std::vector<std::string> expected_range(const std::map<std::string, std::string>& reference,
                                        const std::string& start_key,
                                        const std::string& end_key) {
    std::vector<std::string> results;
    for (auto iterator = reference.lower_bound(start_key);
         iterator != reference.end() && iterator->first <= end_key;
         ++iterator) {
        results.push_back(iterator->second);
    }
    return results;
}

void verify_tree(const smart_parking::BPlusTree& tree,
                 const std::map<std::string, std::string>& reference) {
    for (const auto& entry : reference) {
        assert(tree.search(entry.first));
    }
    assert(tree.range_query("", "~") == expected_range(reference, "", "~"));
}

}  // namespace

int main() {
    // Exercise separator updates after deep splits and cascading merges.
    std::mt19937 rng(4271);
    for (int order : {3,4,5,8}) {
        smart_parking::BPlusTree index(order);
        std::vector<std::string> entries;
        for (int i=0;i<2000;++i) entries.push_back(std::to_string(10000+i));
        std::shuffle(entries.begin(),entries.end(),rng);
        for (const auto& id : entries) assert(index.insert(id,id));
        std::shuffle(entries.begin(),entries.end(),rng);
        for (size_t i=0;i<entries.size();++i) {
            index.remove(entries[i]);
            assert(!index.search(entries[i]));
            if (i%37==0) {
                std::vector<std::string> remaining(entries.begin()+i+1,entries.end());
                std::sort(remaining.begin(),remaining.end());
                assert(index.range_query("","Z")==remaining);
                for (const auto& id : remaining) assert(index.search(id));
            }
        }
    }
    // Empty tree behaviour and invalid ranges.
    smart_parking::BPlusTree tree(4);
    assert(!tree.search(key(10)));
    assert(tree.range_query(key(1), key(99)).empty());
    assert(tree.range_query(key(99), key(1)).empty());
    tree.remove(key(10));

    // Single insertion and duplicate policy: duplicates are rejected and retain
    // their original value.
    assert(tree.insert(key(10), value(key(10))));
    assert(!tree.insert(key(10), "replacement"));
    assert(tree.range_query(key(10), key(10)) ==
           std::vector<std::string>{value(key(10))});
    tree.remove(key(10));
    assert(!tree.search(key(10)));

    // Intentionally shuffled data produces leaf and internal splits. Full-range
    // scans also validate ordered traversal across the linked leaf level.
    const std::vector<int> insertion_order{
        50, 10, 70, 20, 60, 30, 40, 80, 90, 5, 15, 25, 35, 45, 55,
        65, 75, 85, 95, 1, 12, 32, 52, 72, 92};
    std::map<std::string, std::string> reference;
    for (int number : insertion_order) {
        const std::string entry_key = key(number);
        assert(tree.insert(entry_key, value(entry_key)));
        reference.emplace(entry_key, value(entry_key));
    }
    verify_tree(tree, reference);
    assert(!tree.search(key(99)));

    assert(tree.range_query(key(30), key(70)) == expected_range(reference, key(30), key(70)));
    assert(tree.range_query(key(2), key(4)).empty());

    // Alternating removals provoke leaf borrowing/merging, internal rebalancing,
    // and final root adjustment while verifying every remaining entry.
    const std::vector<int> removal_order{
        50, 1, 95, 10, 90, 20, 85, 30, 80, 40, 75, 45, 72,
        52, 12, 25, 35, 55, 65, 5, 15, 32, 60, 70, 92};
    for (int number : removal_order) {
        const std::string entry_key = key(number);
        tree.remove(entry_key);
        reference.erase(entry_key);
        assert(!tree.search(entry_key));
        verify_tree(tree, reference);
    }
    assert(tree.range_query(key(1), key(99)).empty());

    std::cout << "B+ Tree deterministic insertion, range-query, split, and deletion tests passed.\n";
    return 0;
}
