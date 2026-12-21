#include "BTree.hpp"
#include "BPlusTree.hpp"
#include <cassert>
#include <random>
#include <set>
#include <string>
#include <vector>
#ifdef NDEBUG
#error Assertions required
#endif

int main() {
    std::mt19937 rng(16015);
    using Keys = std::vector<std::string>;
    for (int degree : {2, 3, 5}) {
        smart_parking::BTree ids(degree);
        smart_parking::BPlusTree index(degree + 2);
        std::set<std::string> model;
        for (int i = 0; i < 12000; ++i) {
            auto key = std::to_string(rng() % 500);
            if (rng() % 2) {
                if (model.insert(key).second) {
                    ids.insert(key);
                    index.insert(key, key);
                }
            } else {
                model.erase(key);
                ids.remove(key);
                index.remove(key);
            }
            assert(ids.search(key) == (model.count(key) != 0));
            assert(index.search(key) == ids.search(key));
            if (i % 23 == 0) {
                auto end = std::to_string(rng() % 500);
                if (end < key) std::swap(end, key);
                assert(index.range_query(key,end) == Keys(model.lower_bound(key),model.upper_bound(end)));
                assert(ids.traverse() == Keys(model.begin(),model.end()));
                assert(index.range_query("0","999") == ids.traverse());
            }
        }
        for (const auto& key : model) {
            ids.remove(key);
            index.remove(key);
            assert(index.range_query("0","999") == ids.traverse());
        }
        assert(ids.traverse().empty());
    }
}
