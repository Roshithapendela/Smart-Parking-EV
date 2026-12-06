#pragma once

#include <cstddef>
#include <string>
#include <vector>

namespace smart_parking {

/**
 * A custom B+ Tree for ordered availability keys.
 *
 * Internal nodes route searches; leaf nodes retain values and are linked by
 * next_leaf for ordered traversal. Internal keys are separators: key i is the
 * first key stored in child i + 1.
 */
class BPlusTree {
public:
    struct Node {
        std::vector<std::string> keys;
        std::vector<Node*> children;
        std::vector<std::string> values;
        bool is_leaf{true};
        Node* next_leaf{nullptr};  // Used only by leaf nodes for range scans.

        explicit Node(bool leaf = true) : is_leaf(leaf) {}
    };

    explicit BPlusTree(std::size_t order = 4);
    ~BPlusTree();

    BPlusTree(const BPlusTree&) = delete;
    BPlusTree& operator=(const BPlusTree&) = delete;

    /** Returns whether key is stored in a leaf node. */
    bool search(const std::string& key) const;
    /** Inserts a unique entry; returns false when key already exists. */
    bool insert(const std::string& key, const std::string& value);
    /** Removes the entry for key when present. */
    void remove(const std::string& key);
    /** Returns values whose keys fall in the inclusive range. */
    std::vector<std::string> range_query(const std::string& start_key,
                                         const std::string& end_key) const;

private:
    std::size_t order_;
    Node* root_{nullptr};

    Node* find_leaf(const std::string& key, std::vector<Node*>* path = nullptr) const;
    static void delete_subtree(Node* node);
    static std::string first_key(const Node* node);
    static void rebuild_separators(Node* node);
    std::size_t minimum_leaf_keys() const;
    std::size_t minimum_internal_keys() const;
    void insert_in_parent(std::vector<Node*>& path, Node* left, Node* right);
    void split_leaf(std::vector<Node*>& path, Node* leaf);
    void split_internal(std::vector<Node*>& path, Node* node);
    void rebalance_after_remove(std::vector<Node*>& path, Node* node);
};

}  // namespace smart_parking
