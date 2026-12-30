export default {
  group: "Linked lists",
  programs: [
    {
      id: "list-traversal",
      title: "Traverse a linked list",
      about: "Follows each link until there are none left.",
      time: "O(n)",
      space: "O(1)",
      open: "print(curr.val)",
      expected: "10\n20\n30\n40\nNodes: 4",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def traverse(head):
    count = 0
    curr = head
    while curr:
        print(curr.val)
        count += 1
        curr = curr.next
    return count


head = Node(10, Node(20, Node(30, Node(40))))
print("Nodes:", traverse(head))
`,
    },
    {
      id: "reverse-list",
      title: "Reverse a linked list",
      about: "Turns each link round to point at the node before.",
      time: "O(n)",
      space: "O(1)",
      open: "after = curr.next",
      expected: "4\n3\n2\n1",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def reverse(head):
    prev = None
    curr = head
    while curr:
        after = curr.next
        curr.next = prev
        prev = curr
        curr = after
    return prev


node = reverse(Node(1, Node(2, Node(3, Node(4)))))
while node:
    print(node.val)
    node = node.next
`,
      why: {
        reverse: {
          "prev = None": (at) => at.sure(at.node("head") !== null) && "Nothing comes before the first node, so prev starts as None.",
          "curr = head": (at) => at.sure(at.node("head") !== null) && `Start at the first node, ${at.node("head")}.`,
          "while curr:": (at) => {
            if (!at.went()) return at.sure(at.node("prev") !== null) && "curr has gone past the last node, so every link has been turned round.";
            at.sure(!at.leads("prev", "next", "curr")); // a list that loops comes back to nodes that are done
            return `Node ${at.node("curr")}'s link still has to be turned round.`;
          },
          "after = curr.next": (at) => {
            const [curr, next] = [at.node("curr"), at.node("curr.next")];
            at.sure(!at.leads("prev", "next", "curr"));
            return next === null ? `Node ${curr} is the last one, so there's no next node to remember.` : `Remember the next node, ${next}, because node ${curr}'s link is about to change.`;
          },
          "curr.next = prev": (at) => {
            const [curr, prev] = [at.node("curr"), at.node("prev")];
            return prev === null ? `Node ${curr} will be the last one now, so its link has to point at None.` : `Turn node ${curr}'s link round, so it points back at node ${prev}.`;
          },
          "prev = curr": (at) => `Move prev up to node ${at.node("curr")}, the front of the part that's reversed so far.`,
          "curr = after": (at) => (at.node("after") === null ? "There are no more nodes, so curr becomes None." : `Move curr on to node ${at.node("after")}.`),
          "return prev": (at) => at.sure(at.node("prev") !== null) && `Node ${at.node("prev")} is at the front now, so return it as the new first node.`,
        },
      },
    },
    {
      id: "reverse-part",
      title: "Reverse part of a linked list",
      about: "Reverses positions left to right, and leaves the rest.",
      time: "O(n)",
      space: "O(1)",
      open: "moved = curr.next",
      expected: "1\n4\n3\n2\n5",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def reverse_part(head, left, right):
    start = Node(0, head)
    before = start
    for _ in range(left - 1):
        before = before.next
    curr = before.next
    for _ in range(right - left):
        moved = curr.next
        curr.next = moved.next
        moved.next = before.next
        before.next = moved
    return start.next


node = reverse_part(Node(1, Node(2, Node(3, Node(4, Node(5))))), 2, 4)
while node:
    print(node.val)
    node = node.next
`,
    },
    {
      id: "remove-node",
      title: "Remove a linked list node",
      about: "Links the node before straight to the node after.",
      time: "O(n)",
      space: "O(1)",
      open: "if prev.next.val == target:",
      expected: "1\n2\n4",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def remove(head, target):
    start = Node(0, head)
    prev = start
    while prev.next:
        if prev.next.val == target:
            prev.next = prev.next.next
            break
        prev = prev.next
    return start.next


node = remove(Node(1, Node(2, Node(3, Node(4)))), 3)
while node:
    print(node.val)
    node = node.next
`,
    },
    {
      id: "list-insert",
      title: "Insert into a linked list",
      about: "Walks to the place, then links the new node in.",
      time: "O(n)",
      space: "O(1)",
      open: "curr.next = new",
      expected: "1\n2\n3\n4",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def insert(head, val, position):
    new = Node(val)
    if position == 0:
        new.next = head
        return new
    curr = head
    for _ in range(position - 1):
        curr = curr.next
    new.next = curr.next
    curr.next = new
    return head


node = insert(Node(1, Node(2, Node(4))), 3, 2)
while node:
    print(node.val)
    node = node.next
`,
    },
    {
      id: "list-middle",
      title: "Find the middle of a linked list",
      about: "One pointer goes twice as fast, so the other ends up halfway.",
      time: "O(n)",
      space: "O(1)",
      open: "fast = fast.next.next",
      openTime: 2,
      expected: "Middle: 3",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def middle(head):
    slow = head
    fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
    return slow


print("Middle:", middle(Node(1, Node(2, Node(3, Node(4, Node(5)))))).val)
`,
    },
    {
      id: "list-cycle",
      title: "Detect a loop in a linked list",
      about: "If there's a loop, the fast pointer catches up with the slow one.",
      time: "O(n)",
      space: "O(1)",
      open: "if slow is fast:",
      expected: "True",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def has_cycle(head):
    slow = head
    fast = head
    while fast and fast.next:
        slow = slow.next
        fast = fast.next.next
        if slow is fast:
            return True
    return False


last = Node(4)
head = Node(1, Node(2, Node(3, last)))
last.next = head.next
print(has_cycle(head))
`,
    },
    {
      id: "list-merge",
      title: "Merge two sorted linked lists",
      about: "Takes the smaller front node each time.",
      time: "O(n + m)",
      space: "O(1)",
      open: "tail = tail.next",
      openTime: 2,
      expected: "1\n2\n3\n4\n5\n6",
      code: `class Node:
    def __init__(self, val, next=None):
        self.val = val
        self.next = next


def merge(a, b):
    start = Node(0)
    tail = start
    while a and b:
        if a.val <= b.val:
            tail.next = a
            a = a.next
        else:
            tail.next = b
            b = b.next
        tail = tail.next
    tail.next = a or b
    return start.next


node = merge(Node(1, Node(4, Node(6))), Node(2, Node(3, Node(5))))
while node:
    print(node.val)
    node = node.next
`,
    },
  ],
};
