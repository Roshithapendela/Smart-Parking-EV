#include "BTree.hpp"

#include <cassert>
#include <iomanip>
#include <iostream>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

namespace {

std::string slot_id(int number) {
    std::ostringstream stream;
    stream << "S-" << std::setw(3) << std::setfill('0') << number;
    return stream.str();
}

std::vector<std::string> expected_keys(const std::map<std::string, bool>& reference) {
    std::vector<std::string> keys;
    for (const auto& entry : reference) {
        keys.push_back(entry.first);
    }
    return keys;
}

void verify_tree(const smart_parking::BTree& tree,
                 const std::map<std::string, bool>& reference) {
    assert(tree.traverse() == expected_keys(reference));
    for (const auto& entry : reference) {
        assert(tree.search(entry.first));
    }
}

}  // namespace

int main() {
    bool rejected_invalid_degree = false;
    try {
        smart_parking::BTree invalid_tree(1);
    } catch (const std::invalid_argument&) {
        rejected_invalid_degree = true;
    }
    assert(rejected_invalid_degree);

    // Empty tree and deletion from an empty tree.
    smart_parking::BTree tree(2);
    assert(tree.traverse().empty());
    assert(!tree.search(slot_id(1)));
    tree.remove(slot_id(1));
    assert(tree.traverse().empty());

    // Single insertion, duplicate insertion, search, and root deletion.
    tree.insert(slot_id(1));
    assert(tree.search(slot_id(1)));
    assert(tree.traverse() == std::vector<std::string>{slot_id(1)});
    tree.insert(slot_id(1));
    assert(tree.traverse() == std::vector<std::string>{slot_id(1)});
    tree.remove(slot_id(1));
    assert(tree.traverse().empty());

    // Ascending insertion forces root and internal-node splits for degree two.
    std::map<std::string, bool> reference;
    for (int number = 1; number <= 30; ++number) {
        tree.insert(slot_id(number));
        reference.emplace(slot_id(number), true);
    }
    tree.insert(slot_id(10));
    verify_tree(tree, reference);
    assert(!tree.search("S-999"));

    // A mixed removal order exercises leaf deletion, internal replacement,
    // borrowing, merging, and eventual root shrinking.
    const std::vector<int> removal_order{
        15, 1, 30, 8, 22, 2, 29, 14, 16, 3, 28, 7, 23, 4, 27,
        13, 17, 5, 26, 6, 25, 12, 18, 11, 19, 10, 20, 9, 21, 24};
    for (int number : removal_order) {
        tree.remove(slot_id(number));
        reference.erase(slot_id(number));
        verify_tree(tree, reference);
        assert(!tree.search(slot_id(number)));
    }
    assert(tree.traverse().empty());

    // Descending insertion covers the opposite child-selection path.
    smart_parking::BTree descending_tree(2);
    std::map<std::string, bool> descending_reference;
    for (int number = 40; number >= 1; --number) {
        descending_tree.insert(slot_id(number));
        descending_reference.emplace(slot_id(number), true);
    }
    verify_tree(descending_tree, descending_reference);
    for (int number = 40; number >= 1; --number) {
        descending_tree.remove(slot_id(number));
        descending_reference.erase(slot_id(number));
        verify_tree(descending_tree, descending_reference);
    }

    std::cout << "B-Tree deterministic insertion, search, split, and deletion tests passed.\n";
    return 0;
}
