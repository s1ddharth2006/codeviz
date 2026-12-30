export default {
  group: "Trees and heaps",
  programs: [
    {
      id: "tree-traversal",
      title: "Tree traversal: in-order",
      about: "Left side, then the node, then the right side.",
      time: "O(n)",
      space: "O(n)",
      open: "in_order(node.left, out)",
      expected: "[1, 3, 4, 6, 8, 9]",
      code: `class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def in_order(node, out):
    if node is None:
        return
    in_order(node.left, out)
    out.append(node.val)
    in_order(node.right, out)


root = Node(6, Node(3, Node(1), Node(4)), Node(8, None, Node(9)))
result = []
in_order(root, result)
print(result)
`,
      why: {
        in_order: {
          "if node is None:": (at) => (at.node("node") === null ? "There's no node here, so there's nothing to visit." : `This is node ${at.node("node")}. Its left side comes first, then the node, then its right side.`),
          "return": (at) => {
            const up = at.caller();
            at.sure(up);
            const parent = up.locals.node;
            const name = parent && at.line.step.heap[parent.ref]?.attrs?.val;
            at.sure(name !== undefined);
            return `Go back to node ${at.name(name)}.`;
          },
          "in_order(node.left, out)": (at) => (at.node("node.left") === null ? `Go left from node ${at.node("node")} first, though there's nothing there.` : `Everything on the left of node ${at.node("node")} comes first, so go to node ${at.node("node.left")}.`),
          "out.append(node.val)": (at) => `The left side of node ${at.node("node")} is done, so it's this node's turn: add ${at.say("node.val")} to out.`,
          "in_order(node.right, out)": (at) => (at.node("node.right") === null ? `Now the right side of node ${at.node("node")}, though there's nothing there.` : `Now the right side of node ${at.node("node")}, so go to node ${at.node("node.right")}.`),
        },
      },
    },
    {
      id: "tree-pre-order",
      title: "Tree traversal: pre-order",
      about: "The node first, then its left and right sides.",
      time: "O(n)",
      space: "O(n)",
      open: "out.append(node.val)",
      expected: "[6, 3, 1, 4, 8, 9]",
      code: `class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def pre_order(node, out):
    if node is None:
        return
    out.append(node.val)
    pre_order(node.left, out)
    pre_order(node.right, out)


root = Node(6, Node(3, Node(1), Node(4)), Node(8, None, Node(9)))
result = []
pre_order(root, result)
print(result)
`,
    },
    {
      id: "tree-post-order",
      title: "Tree traversal: post-order",
      about: "Both sides first, and the node last.",
      time: "O(n)",
      space: "O(n)",
      open: "post_order(node.left, out)",
      expected: "[1, 4, 3, 9, 8, 6]",
      code: `class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def post_order(node, out):
    if node is None:
        return
    post_order(node.left, out)
    post_order(node.right, out)
    out.append(node.val)


root = Node(6, Node(3, Node(1), Node(4)), Node(8, None, Node(9)))
result = []
post_order(root, result)
print(result)
`,
    },
    {
      id: "tree-level-order",
      title: "Tree traversal: level by level",
      about: "Goes across each level before the next, using a queue.",
      time: "O(n)",
      space: "O(n)",
      open: "out.append(node.val)",
      expected: "[6, 3, 8, 1, 4, 9]",
      code: `from collections import deque


class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def level_order(root):
    out = []
    queue = deque([root])
    while queue:
        node = queue.popleft()
        out.append(node.val)
        if node.left:
            queue.append(node.left)
        if node.right:
            queue.append(node.right)
    return out


root = Node(6, Node(3, Node(1), Node(4)), Node(8, None, Node(9)))
print(level_order(root))
`,
    },
    {
      id: "bst-insert",
      title: "Binary search tree insert",
      about: "Goes left for smaller values and right for bigger ones.",
      time: "O(h), where h is the tree's height",
      space: "O(h)",
      open: "if val < node.val:",
      openTime: 10,
      expected: "[1, 3, 4, 6, 7, 8, 9]",
      code: `class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def insert(node, val):
    if node is None:
        return Node(val)
    if val < node.val:
        node.left = insert(node.left, val)
    else:
        node.right = insert(node.right, val)
    return node


def in_order(node):
    if node is None:
        return []
    return in_order(node.left) + [node.val] + in_order(node.right)


root = None
for val in [6, 3, 8, 1, 4, 9, 7]:
    root = insert(root, val)
print(in_order(root))
`,
    },
    {
      id: "tree-height",
      title: "Height of a tree",
      about: "One more than the taller of its two sides.",
      time: "O(n)",
      space: "O(h), where h is the tree's height",
      open: "return 1 + max(height(node.left), height(node.right))",
      openTime: 2,
      expected: "Height: 3",
      code: `class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def height(node):
    if node is None:
        return 0
    return 1 + max(height(node.left), height(node.right))


print("Height:", height(Node(6, Node(3, Node(1), Node(4)), Node(8, None, Node(9)))))
`,
    },
    {
      id: "bst-search",
      title: "Binary search tree: search",
      about: "Each comparison rules out one whole side.",
      time: "O(h), where h is the tree's height",
      space: "O(1)",
      open: "if target == node.val:",
      openTime: 2,
      expected: "True\nFalse",
      code: `class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def search(node, target):
    while node:
        if target == node.val:
            return True
        if target < node.val:
            node = node.left
        else:
            node = node.right
    return False


root = Node(8, Node(3, Node(1), Node(6)), Node(10, None, Node(14)))
print(search(root, 6))
print(search(root, 9))
`,
    },
    {
      id: "bst-delete",
      title: "Binary search tree: delete",
      about: "A node with two children takes the next value up, which is then deleted below.",
      time: "O(h), where h is the tree's height",
      space: "O(h)",
      open: "node.val = heir.val",
      expected: "[1, 4, 6, 7, 8, 9]",
      code: `class Node:
    def __init__(self, val, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right


def delete(node, val):
    if node is None:
        return None
    if val < node.val:
        node.left = delete(node.left, val)
    elif val > node.val:
        node.right = delete(node.right, val)
    elif node.left is None:
        return node.right
    elif node.right is None:
        return node.left
    else:
        heir = node.right
        while heir.left:
            heir = heir.left
        node.val = heir.val
        node.right = delete(node.right, heir.val)
    return node


def in_order(node):
    if node is None:
        return []
    return in_order(node.left) + [node.val] + in_order(node.right)


root = Node(6, Node(3, Node(1), Node(4)), Node(8, Node(7), Node(9)))
print(in_order(delete(root, 3)))
`,
    },
    {
      id: "trie",
      title: "Trie (prefix tree)",
      about: "Words that start the same share a path.",
      time: "O(k) for a word of k letters",
      space: "O(k) for each new word",
      open: "node = node.children[ch]",
      openTime: 6,
      expected: "True False True",
      code: `class Trie:
    def __init__(self):
        self.children = {}
        self.end = False


def add(root, word):
    node = root
    for ch in word:
        if ch not in node.children:
            node.children[ch] = Trie()
        node = node.children[ch]
    node.end = True


def has(root, word):
    node = root
    for ch in word:
        if ch not in node.children:
            return False
        node = node.children[ch]
    return node.end


root = Trie()
for word in ["car", "cat", "do"]:
    add(root, word)
print(has(root, "cat"), has(root, "ca"), has(root, "do"))
`,
    },
    {
      id: "heap-push-pop",
      title: "Heap: push and pop",
      about: "The smallest item is always on top.",
      time: "O(log n) for each push or pop",
      space: "O(n)",
      open: "print(heapq.heappop(heap))",
      expected: "1\n2\n3\n5\n8\n9",
      code: `import heapq

heap = []
for n in [5, 3, 8, 1, 9, 2]:
    heapq.heappush(heap, n)
while heap:
    print(heapq.heappop(heap))
`,
    },
  ],
};
