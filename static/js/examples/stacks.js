export default {
  group: "Stacks and queues",
  programs: [
    {
      id: "brackets",
      title: "Balanced brackets (stack)",
      about: "Each closing bracket must match the last one still open.",
      time: "O(n)",
      space: "O(n)",
      open: "elif not stack or stack.pop() != pairs[ch]:",
      expected: "True False",
      code: `def is_balanced(text):
    pairs = {")": "(", "]": "[", "}": "{"}
    stack = []
    for ch in text:
        if ch in "([{":
            stack.append(ch)
        elif not stack or stack.pop() != pairs[ch]:
            return False
    return not stack


print(is_balanced("{[()]()}"), is_balanced("([)]"))
`,
    },
    {
      id: "next-greater",
      title: "Next greater number (stack)",
      about: "Keeps numbers on a stack until a bigger one comes along.",
      time: "O(n)",
      space: "O(n)",
      open: "while stack and nums[stack[-1]] < nums[i]:",
      openTime: 4,
      expected: "[5, 5, 6, 6, -1, -1]",
      code: `def next_greater(nums):
    out = [-1] * len(nums)
    stack = []
    for i in range(len(nums)):
        while stack and nums[stack[-1]] < nums[i]:
            out[stack.pop()] = nums[i]
        stack.append(i)
    return out


print(next_greater([2, 1, 5, 3, 6, 4]))
`,
    },
    {
      id: "two-stack-queue",
      title: "Queue from two stacks",
      about: "Tipping one stack into another turns last-in into first-out.",
      time: "O(1) on average for each push or pop",
      space: "O(n)",
      open: "self.outbox.append(self.inbox.pop())",
      openTime: 2,
      expected: "1\n2 3 4",
      code: `class Queue:
    def __init__(self):
        self.inbox = []
        self.outbox = []

    def push(self, item):
        self.inbox.append(item)

    def pop(self):
        if not self.outbox:
            while self.inbox:
                self.outbox.append(self.inbox.pop())
        return self.outbox.pop()


queue = Queue()
for n in (1, 2, 3):
    queue.push(n)
print(queue.pop())
queue.push(4)
print(queue.pop(), queue.pop(), queue.pop())
`,
    },
  ],
};
