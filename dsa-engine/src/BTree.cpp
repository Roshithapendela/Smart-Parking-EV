#include "BTree.hpp"

#include <algorithm>
#include <stdexcept>
#include <utility>

namespace smart_parking {

BTree::BTree(std::size_t minimum_degree) : minimum_degree_(minimum_degree) {
    if (minimum_degree_ < 2) {
        throw std::invalid_argument("B-Tree minimum degree must be at least 2");
    }
}

bool BTree::search(const std::string& key) const {
    return search_node(root_.get(), key);
}

std::vector<std::string> BTree::traverse() const {
    std::vector<std::string> keys;
    traverse_node(root_.get(), keys);
    return keys;
}

void BTree::insert(const std::string& key) {
    if (search(key)) {
        return;
    }

    if (!root_) {
        root_ = std::make_unique<Node>(true);
        root_->keys.push_back(key);
        update_key_count(*root_);
        return;
    }

    const std::size_t maximum_keys = 2 * minimum_degree_ - 1;
    if (root_->keys.size() == maximum_keys) {
        auto new_root = std::make_unique<Node>(false);
        new_root->children.push_back(std::move(root_));
        split_child(*new_root, 0);
        root_ = std::move(new_root);
    }

    insert_non_full(*root_, key);
}

void BTree::remove(const std::string& key) {
    if (!root_) {
        return;
    }

    remove_from_node(*root_, key);

    if (root_->keys.empty()) {
        if (root_->is_leaf) {
            root_.reset();
        } else {
            root_ = std::move(root_->children.front());
        }
    }
}

void BTree::update_key_count(Node& node) {
    node.key_count = node.keys.size();
}

bool BTree::search_node(const Node* node, const std::string& key) {
    if (!node) {
        return false;
    }

    const auto position = std::lower_bound(node->keys.begin(), node->keys.end(), key);
    if (position != node->keys.end() && *position == key) {
        return true;
    }

    if (node->is_leaf) {
        return false;
    }

    const std::size_t child_index = static_cast<std::size_t>(position - node->keys.begin());
    return search_node(node->children[child_index].get(), key);
}

void BTree::traverse_node(const Node* node, std::vector<std::string>& keys) {
    if (!node) {
        return;
    }

    for (std::size_t index = 0; index < node->keys.size(); ++index) {
        if (!node->is_leaf) {
            traverse_node(node->children[index].get(), keys);
        }
        keys.push_back(node->keys[index]);
    }

    if (!node->is_leaf) {
        traverse_node(node->children.back().get(), keys);
    }
}

void BTree::split_child(Node& parent, std::size_t child_index) {
    Node& full_child = *parent.children[child_index];
    auto right_child = std::make_unique<Node>(full_child.is_leaf);
    const std::string middle_key = full_child.keys[minimum_degree_ - 1];

    right_child->keys.insert(right_child->keys.end(),
                             std::make_move_iterator(full_child.keys.begin() + minimum_degree_),
                             std::make_move_iterator(full_child.keys.end()));
    full_child.keys.resize(minimum_degree_ - 1);

    if (!full_child.is_leaf) {
        right_child->children.insert(
            right_child->children.end(),
            std::make_move_iterator(full_child.children.begin() + minimum_degree_),
            std::make_move_iterator(full_child.children.end()));
        full_child.children.resize(minimum_degree_);
    }

    parent.keys.insert(parent.keys.begin() + static_cast<std::ptrdiff_t>(child_index), middle_key);
    parent.children.insert(parent.children.begin() + static_cast<std::ptrdiff_t>(child_index + 1),
                           std::move(right_child));
    update_key_count(full_child);
    update_key_count(*parent.children[child_index + 1]);
    update_key_count(parent);
}

void BTree::insert_non_full(Node& node, const std::string& key) {
    auto position = std::lower_bound(node.keys.begin(), node.keys.end(), key);
    std::size_t child_index = static_cast<std::size_t>(position - node.keys.begin());

    if (node.is_leaf) {
        node.keys.insert(position, key);
        update_key_count(node);
        return;
    }

    const std::size_t maximum_keys = 2 * minimum_degree_ - 1;
    if (node.children[child_index]->keys.size() == maximum_keys) {
        split_child(node, child_index);
        if (key > node.keys[child_index]) {
            ++child_index;
        }
    }

    insert_non_full(*node.children[child_index], key);
}

void BTree::remove_from_node(Node& node, const std::string& key) {
    const auto position = std::lower_bound(node.keys.begin(), node.keys.end(), key);
    std::size_t key_index = static_cast<std::size_t>(position - node.keys.begin());

    if (position != node.keys.end() && *position == key) {
        if (node.is_leaf) {
            node.keys.erase(position);
            update_key_count(node);
        } else {
            remove_from_internal_node(node, key_index);
        }
        return;
    }

    if (node.is_leaf) {
        return;
    }

    const bool is_last_child = key_index == node.keys.size();
    if (node.children[key_index]->keys.size() < minimum_degree_) {
        fill_child(node, key_index);
    }

    if (is_last_child && key_index > node.keys.size()) {
        --key_index;
    }
    remove_from_node(*node.children[key_index], key);
}

void BTree::remove_from_internal_node(Node& node, std::size_t key_index) {
    const std::string key = node.keys[key_index];

    if (node.children[key_index]->keys.size() >= minimum_degree_) {
        const std::string replacement = predecessor(*node.children[key_index]);
        node.keys[key_index] = replacement;
        remove_from_node(*node.children[key_index], replacement);
    } else if (node.children[key_index + 1]->keys.size() >= minimum_degree_) {
        const std::string replacement = successor(*node.children[key_index + 1]);
        node.keys[key_index] = replacement;
        remove_from_node(*node.children[key_index + 1], replacement);
    } else {
        merge_children(node, key_index);
        remove_from_node(*node.children[key_index], key);
    }
}

void BTree::fill_child(Node& parent, std::size_t child_index) {
    if (child_index > 0 && parent.children[child_index - 1]->keys.size() >= minimum_degree_) {
        borrow_from_previous(parent, child_index);
    } else if (child_index < parent.keys.size() &&
               parent.children[child_index + 1]->keys.size() >= minimum_degree_) {
        borrow_from_next(parent, child_index);
    } else if (child_index < parent.keys.size()) {
        merge_children(parent, child_index);
    } else {
        merge_children(parent, child_index - 1);
    }
}

void BTree::borrow_from_previous(Node& parent, std::size_t child_index) {
    Node& child = *parent.children[child_index];
    Node& sibling = *parent.children[child_index - 1];

    child.keys.insert(child.keys.begin(), parent.keys[child_index - 1]);
    parent.keys[child_index - 1] = sibling.keys.back();
    sibling.keys.pop_back();

    if (!child.is_leaf) {
        child.children.insert(child.children.begin(), std::move(sibling.children.back()));
        sibling.children.pop_back();
    }

    update_key_count(child);
    update_key_count(sibling);
    update_key_count(parent);
}

void BTree::borrow_from_next(Node& parent, std::size_t child_index) {
    Node& child = *parent.children[child_index];
    Node& sibling = *parent.children[child_index + 1];

    child.keys.push_back(parent.keys[child_index]);
    parent.keys[child_index] = sibling.keys.front();
    sibling.keys.erase(sibling.keys.begin());

    if (!child.is_leaf) {
        child.children.push_back(std::move(sibling.children.front()));
        sibling.children.erase(sibling.children.begin());
    }

    update_key_count(child);
    update_key_count(sibling);
    update_key_count(parent);
}

void BTree::merge_children(Node& parent, std::size_t key_index) {
    Node& left_child = *parent.children[key_index];
    std::unique_ptr<Node> right_child = std::move(parent.children[key_index + 1]);

    left_child.keys.push_back(parent.keys[key_index]);
    left_child.keys.insert(left_child.keys.end(),
                           std::make_move_iterator(right_child->keys.begin()),
                           std::make_move_iterator(right_child->keys.end()));
    if (!left_child.is_leaf) {
        left_child.children.insert(left_child.children.end(),
                                   std::make_move_iterator(right_child->children.begin()),
                                   std::make_move_iterator(right_child->children.end()));
    }

    parent.keys.erase(parent.keys.begin() + static_cast<std::ptrdiff_t>(key_index));
    parent.children.erase(parent.children.begin() + static_cast<std::ptrdiff_t>(key_index + 1));
    update_key_count(left_child);
    update_key_count(parent);
}

std::string BTree::predecessor(const Node& node) {
    const Node* current = &node;
    while (!current->is_leaf) {
        current = current->children.back().get();
    }
    return current->keys.back();
}

std::string BTree::successor(const Node& node) {
    const Node* current = &node;
    while (!current->is_leaf) {
        current = current->children.front().get();
    }
    return current->keys.front();
}

}  // namespace smart_parking
