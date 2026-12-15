#include "BPlusTree.hpp"

#include <algorithm>
#include <stdexcept>

namespace smart_parking {

BPlusTree::BPlusTree(std::size_t order) : order_(order) {
    if (order_ < 3) throw std::invalid_argument("B+ Tree order must be at least 3");
}
BPlusTree::~BPlusTree() { delete_subtree(root_); }

bool BPlusTree::search(const std::string& key) const {
    Node* leaf = find_leaf(key);
    return leaf != nullptr && std::binary_search(leaf->keys.begin(), leaf->keys.end(), key);
}

bool BPlusTree::insert(const std::string& key, const std::string& value) {
    if (!root_) { root_ = new Node; root_->keys.push_back(key); root_->values.push_back(value); return true; }
    std::vector<Node*> path;
    Node* leaf = find_leaf(key, &path);
    auto found = std::lower_bound(leaf->keys.begin(), leaf->keys.end(), key);
    if (found != leaf->keys.end() && *found == key) return false;
    const std::size_t index = static_cast<std::size_t>(found - leaf->keys.begin());
    leaf->keys.insert(found, key);
    leaf->values.insert(leaf->values.begin() + static_cast<std::ptrdiff_t>(index), value);
    if (leaf->keys.size() >= order_) split_leaf(path, leaf);
    // A key below a non-leftmost subtree minimum would have been routed left.
    // Splits refresh their own separators in insert_in_parent.
    return true;
}

void BPlusTree::remove(const std::string& key) {
    if (!root_) return;
    std::vector<Node*> path;
    Node* leaf = find_leaf(key, &path);
    auto found = std::lower_bound(leaf->keys.begin(), leaf->keys.end(), key);
    if (found == leaf->keys.end() || *found != key) return;
    const std::size_t index = static_cast<std::size_t>(found - leaf->keys.begin());
    leaf->keys.erase(found);
    leaf->values.erase(leaf->values.begin() + static_cast<std::ptrdiff_t>(index));
    if (leaf == root_) {
        if (leaf->keys.empty()) { delete root_; root_ = nullptr; }
        return;
    }
    rebalance_after_remove(path, leaf);
    // Merged parents have already been refreshed and popped from the path.
    for (auto it = path.rbegin(); it != path.rend(); ++it) rebuild_separators(*it);
}

std::vector<std::string> BPlusTree::range_query(const std::string& start_key, const std::string& end_key) const {
    std::vector<std::string> results;
    if (!root_ || start_key > end_key) return results;
    for (Node* leaf = find_leaf(start_key); leaf; leaf = leaf->next_leaf) {
        for (std::size_t i = 0; i < leaf->keys.size(); ++i) {
            if (leaf->keys[i] < start_key) continue;
            if (leaf->keys[i] > end_key) return results;
            results.push_back(leaf->values[i]);
        }
    }
    return results;
}

BPlusTree::Node* BPlusTree::find_leaf(const std::string& key, std::vector<Node*>* path) const {
    Node* node = root_;
    while (node && !node->is_leaf) {
        if (path) path->push_back(node);
        auto place = std::upper_bound(node->keys.begin(), node->keys.end(), key);
        node = node->children[static_cast<std::size_t>(place - node->keys.begin())];
    }
    return node;
}

void BPlusTree::delete_subtree(Node* node) {
    if (!node) return;
    for (Node* child : node->children) delete_subtree(child);
    delete node;
}

std::string BPlusTree::first_key(const Node* node) {
    while (!node->is_leaf) node = node->children.front();
    return node->keys.front();
}

void BPlusTree::rebuild_separators(Node* node) {
    if (!node || node->is_leaf) return;
    node->keys.clear();
    for (std::size_t i = 1; i < node->children.size(); ++i) node->keys.push_back(first_key(node->children[i]));
}

std::size_t BPlusTree::minimum_leaf_keys() const { return order_ / 2; }
std::size_t BPlusTree::minimum_internal_keys() const { return (order_ + 1) / 2 - 1; }

void BPlusTree::split_leaf(std::vector<Node*>& path, Node* leaf) {
    Node* right = new Node;
    const std::size_t split = (leaf->keys.size() + 1) / 2;
    right->keys.assign(leaf->keys.begin() + static_cast<std::ptrdiff_t>(split), leaf->keys.end());
    right->values.assign(leaf->values.begin() + static_cast<std::ptrdiff_t>(split), leaf->values.end());
    leaf->keys.resize(split); leaf->values.resize(split);
    right->next_leaf = leaf->next_leaf; leaf->next_leaf = right;
    insert_in_parent(path, leaf, right);
}

void BPlusTree::insert_in_parent(std::vector<Node*>& path, Node* left, Node* right) {
    if (path.empty()) {
        root_ = new Node(false); root_->children = {left, right}; rebuild_separators(root_); return;
    }
    Node* parent = path.back();
    auto place = std::find(parent->children.begin(), parent->children.end(), left);
    const std::size_t index = static_cast<std::size_t>(place - parent->children.begin());
    parent->children.insert(parent->children.begin() + static_cast<std::ptrdiff_t>(index + 1), right);
    rebuild_separators(parent);
    if (parent->keys.size() >= order_) split_internal(path, parent);
}

void BPlusTree::split_internal(std::vector<Node*>& path, Node* node) {
    Node* right = new Node(false);
    const std::size_t split = node->children.size() / 2;
    right->children.assign(node->children.begin() + static_cast<std::ptrdiff_t>(split), node->children.end());
    node->children.resize(split);
    rebuild_separators(node); rebuild_separators(right);
    path.pop_back();
    insert_in_parent(path, node, right);
}

void BPlusTree::rebalance_after_remove(std::vector<Node*>& path, Node* node) {
    while (node != root_) {
        const std::size_t minimum = node->is_leaf ? minimum_leaf_keys() : minimum_internal_keys();
        if (node->keys.size() >= minimum) break;
        Node* parent = path.back();
        auto place = std::find(parent->children.begin(), parent->children.end(), node);
        const std::size_t index = static_cast<std::size_t>(place - parent->children.begin());
        Node* left = index ? parent->children[index - 1] : nullptr;
        Node* right = index + 1 < parent->children.size() ? parent->children[index + 1] : nullptr;
        if (left && left->keys.size() > minimum) {
            if (node->is_leaf) { node->keys.insert(node->keys.begin(), left->keys.back()); node->values.insert(node->values.begin(), left->values.back()); left->keys.pop_back(); left->values.pop_back(); }
            else { node->children.insert(node->children.begin(), left->children.back()); left->children.pop_back(); }
            rebuild_separators(left);
            rebuild_separators(node);
            break;
        }
        if (right && right->keys.size() > minimum) {
            if (node->is_leaf) { node->keys.push_back(right->keys.front()); node->values.push_back(right->values.front()); right->keys.erase(right->keys.begin()); right->values.erase(right->values.begin()); }
            else { node->children.push_back(right->children.front()); right->children.erase(right->children.begin()); }
            rebuild_separators(right);
            rebuild_separators(node);
            break;
        }
        if (left) {
            if (node->is_leaf) { left->keys.insert(left->keys.end(), node->keys.begin(), node->keys.end()); left->values.insert(left->values.end(), node->values.begin(), node->values.end()); left->next_leaf = node->next_leaf; }
            else left->children.insert(left->children.end(), node->children.begin(), node->children.end());
            parent->children.erase(parent->children.begin() + static_cast<std::ptrdiff_t>(index)); delete node;
        } else {
            if (node->is_leaf) { node->keys.insert(node->keys.end(), right->keys.begin(), right->keys.end()); node->values.insert(node->values.end(), right->values.begin(), right->values.end()); node->next_leaf = right->next_leaf; }
            else node->children.insert(node->children.end(), right->children.begin(), right->children.end());
            parent->children.erase(parent->children.begin() + static_cast<std::ptrdiff_t>(index + 1)); delete right;
        }
        rebuild_separators(left ? left : node);
        rebuild_separators(parent); node = parent; path.pop_back();
    }
    if (root_ && !root_->is_leaf && root_->children.size() == 1) { Node* old_root = root_; root_ = root_->children.front(); old_root->children.clear(); delete old_root; }
}

}  // namespace smart_parking
