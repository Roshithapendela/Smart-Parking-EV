#pragma once

#include <cstddef>
#include <memory>
#include <string>
#include <vector>

namespace smart_parking {

/**
 * A custom B-Tree index for unique parking-slot identifiers.
 *
 * The minimum degree t determines node limits: each non-root node will hold
 * between t - 1 and 2t - 1 keys. The root has relaxed minimum-size rules.
 */
class BTree {
public:
    struct Node {
        std::vector<std::string> keys;
        std::vector<std::unique_ptr<Node>> children;
        std::size_t key_count{0};
        bool is_leaf{true};

        explicit Node(bool leaf = true) : is_leaf(leaf) {}
    };

    explicit BTree(std::size_t minimum_degree);

    /** Returns whether key is present in the tree. */
    bool search(const std::string& key) const;
    /** Returns keys in ascending order. */
    std::vector<std::string> traverse() const;
    /** Adds a unique key. Inserting an existing key has no effect. */
    void insert(const std::string& key);
    /** Removes key when present. */
    void remove(const std::string& key);

private:
    std::size_t minimum_degree_;
    std::unique_ptr<Node> root_;

    static void update_key_count(Node& node);
    static bool search_node(const Node* node, const std::string& key);
    static void traverse_node(const Node* node, std::vector<std::string>& keys);

    void split_child(Node& parent, std::size_t child_index);
    void insert_non_full(Node& node, const std::string& key);

    void remove_from_node(Node& node, const std::string& key);
    void remove_from_internal_node(Node& node, std::size_t key_index);
    void fill_child(Node& parent, std::size_t child_index);
    void borrow_from_previous(Node& parent, std::size_t child_index);
    void borrow_from_next(Node& parent, std::size_t child_index);
    void merge_children(Node& parent, std::size_t key_index);
    static std::string predecessor(const Node& node);
    static std::string successor(const Node& node);
};

}  // namespace smart_parking
