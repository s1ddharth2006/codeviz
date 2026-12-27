export default {
  group: "Doubly linked lists",
  programs: [
    {
      id: "doubly-traversal",
      title: "Traverse a doubly linked list",
      about: "Goes forward by next, then all the way back by prev.",
      time: "O(n)",
      space: "O(1)",
      open: "last = node",
      openTime: 2,
      expected: "10 20 30\n30 20 10",
      code: `class Node:
    def __init__(self, val):
        self.val = val
        self.prev = None
        self.next = None


def build(values):
    head = tail = None
    for val in values:
        node = Node(val)
        if tail is None:
            head = node
        else:
            node.prev = tail
            tail.next = node
        tail = node
    return head


def traverse(head):
    last = None
    node = head
    while node:
        print(node.val, end=" " if node.next else "\\n")
        last = node
        node = node.next
    node = last
    while node:
        print(node.val, end=" " if node.prev else "\\n")
        node = node.prev


traverse(build([10, 20, 30]))
`,
    },
    {
      id: "doubly-insert",
      title: "Insert into a doubly linked list",
      about: "A new node needs up to four links: two of its own and one each side.",
      time: "O(1), once you're at the right node",
      space: "O(1)",
      open: "node.next = new",
      expected: "0\n1\n2\n3\n4\n5",
      code: `class Node:
    def __init__(self, val):
        self.val = val
        self.prev = None
        self.next = None


def build(values):
    head = tail = None
    for val in values:
        node = Node(val)
        if tail is None:
            head = node
        else:
            node.prev = tail
            tail.next = node
        tail = node
    return head


def insert_front(head, val):
    new = Node(val)
    new.next = head
    if head:
        head.prev = new
    return new


def insert_after(node, val):
    new = Node(val)
    new.prev = node
    new.next = node.next
    if node.next:
        node.next.prev = new
    node.next = new


head = build([1, 2, 4])
insert_after(head.next, 3)
insert_after(head.next.next.next, 5)
node = insert_front(head, 0)
while node:
    print(node.val)
    node = node.next
`,
    },
    {
      id: "doubly-delete",
      title: "Delete from a doubly linked list",
      about: "Joins the nodes on each side, so no second pointer is needed.",
      time: "O(n) to find it, O(1) to remove it",
      space: "O(1)",
      open: "node.next.prev = node.prev",
      expected: "1\n2\n4",
      code: `class Node:
    def __init__(self, val):
        self.val = val
        self.prev = None
        self.next = None


def build(values):
    head = tail = None
    for val in values:
        node = Node(val)
        if tail is None:
            head = node
        else:
            node.prev = tail
            tail.next = node
        tail = node
    return head


def delete(head, target):
    node = head
    while node and node.val != target:
        node = node.next
    if node is None:
        return head
    if node.prev:
        node.prev.next = node.next
    else:
        head = node.next
    if node.next:
        node.next.prev = node.prev
    return head


node = delete(build([1, 2, 3, 4]), 3)
while node:
    print(node.val)
    node = node.next
`,
    },
    {
      id: "doubly-reverse",
      title: "Reverse a doubly linked list",
      about: "Swaps next and prev on every node.",
      time: "O(n)",
      space: "O(1)",
      open: "node.next, node.prev = node.prev, node.next",
      openTime: 3,
      expected: "4\n3\n2\n1",
      code: `class Node:
    def __init__(self, val):
        self.val = val
        self.prev = None
        self.next = None


def build(values):
    head = tail = None
    for val in values:
        node = Node(val)
        if tail is None:
            head = node
        else:
            node.prev = tail
            tail.next = node
        tail = node
    return head


def reverse(head):
    node = head
    while node:
        node.next, node.prev = node.prev, node.next
        head = node
        node = node.prev  # prev now leads forwards
    return head


node = reverse(build([1, 2, 3, 4]))
while node:
    print(node.val)
    node = node.next
`,
    },
    {
      id: "lru-cache",
      title: "LRU cache",
      about: "A dictionary finds nodes at once, and a doubly linked list keeps their order.",
      time: "O(1) for each get or put",
      space: "O(n)",
      open: "self.remove(oldest)",
      expected: "one\nNone\nthree",
      code: `class Node:
    def __init__(self, key, val):
        self.key = key
        self.val = val
        self.prev = None
        self.next = None


class Cache:
    def __init__(self, size):
        self.size = size
        self.nodes = {}
        self.old = Node("old", None)
        self.new = Node("new", None)
        self.old.next = self.new
        self.new.prev = self.old

    def remove(self, node):
        node.prev.next = node.next
        node.next.prev = node.prev

    def add_newest(self, node):
        node.prev = self.new.prev
        node.next = self.new
        self.new.prev.next = node
        self.new.prev = node

    def get(self, key):
        if key not in self.nodes:
            return None
        node = self.nodes[key]
        self.remove(node)
        self.add_newest(node)
        return node.val

    def put(self, key, val):
        if key in self.nodes:
            self.remove(self.nodes[key])
        self.nodes[key] = Node(key, val)
        self.add_newest(self.nodes[key])
        if len(self.nodes) > self.size:
            oldest = self.old.next
            self.remove(oldest)
            del self.nodes[oldest.key]


cache = Cache(2)
cache.put(1, "one")
cache.put(2, "two")
print(cache.get(1))
cache.put(3, "three")
print(cache.get(2))
print(cache.get(3))
`,
    },
  ],
};
