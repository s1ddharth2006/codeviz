export default {
  group: "Arrays and strings",
  programs: [
    {
      id: "two-pointers",
      title: "Two pointers",
      about: "Moves in from both ends of a sorted list to find a pair.",
      time: "O(n)",
      space: "O(1)",
      open: "if total == target:",
      openTime: 4,
      expected: "(4, 6)",
      code: `def pair_with_sum(nums, target):
    left = 0
    right = len(nums) - 1
    while left < right:
        total = nums[left] + nums[right]
        if total == target:
            return nums[left], nums[right]
        if total < target:
            left += 1
        else:
            right -= 1
    return None


print(pair_with_sum([1, 3, 4, 6, 8, 11, 15], 10))
`,
    },
    {
      id: "sliding-window",
      title: "Sliding window",
      about: "Moves a window along, adding one number and dropping another.",
      time: "O(n)",
      space: "O(1)",
      open: "total += nums[right] - nums[left]",
      openTime: 2,
      expected: "12",
      code: `def best_window(nums, size):
    total = 0
    for i in range(size):
        total += nums[i]
    best = total
    for right in range(size, len(nums)):
        left = right - size
        total += nums[right] - nums[left]
        best = max(best, total)
    return best


print(best_window([2, 1, 5, 1, 3, 2, 7], 3))
`,
    },
    {
      id: "prefix-sums",
      title: "Prefix sums",
      about: "Adds up once, so any range's total is one subtraction.",
      time: "O(n) to build, then O(1) for each total",
      space: "O(n)",
      open: "return totals[end + 1] - totals[start]",
      expected: "6\n19",
      code: `def prefix_sums(nums):
    totals = [0]
    for n in nums:
        totals.append(totals[-1] + n)
    return totals


def range_sum(totals, start, end):
    return totals[end + 1] - totals[start]


totals = prefix_sums([3, 1, 4, 1, 5, 9])
print(range_sum(totals, 1, 3))
print(range_sum(totals, 2, 5))
`,
    },
    {
      id: "max-subarray",
      title: "Maximum subarray (Kadane)",
      about: "Drops the total so far whenever starting again would be better.",
      time: "O(n)",
      space: "O(1)",
      open: "best = max(best, current)",
      openTime: 4,
      expected: "6",
      code: `def max_subarray(nums):
    best = current = nums[0]
    for i in range(1, len(nums)):
        current = max(nums[i], current + nums[i])
        best = max(best, current)
    return best


print(max_subarray([-2, 1, -3, 4, -1, 2, 1, -5, 4]))
`,
    },
    {
      id: "palindrome",
      title: "Palindrome check",
      about: "Compares letters from both ends, moving towards the middle.",
      time: "O(n)",
      space: "O(n), for the tidied copy",
      open: "if letters[left] != letters[right]:",
      openTime: 3,
      expected: "True",
      code: `def is_palindrome(text):
    letters = [ch for ch in text.lower() if ch.isalnum()]
    left = 0
    right = len(letters) - 1
    while left < right:
        if letters[left] != letters[right]:
            return False
        left += 1
        right -= 1
    return True


print(is_palindrome("Never odd or even"))
`,
    },
    {
      id: "anagram",
      title: "Anagram check",
      about: "Counts letters in a dictionary, then uses them up.",
      time: "O(n)",
      space: "O(n)",
      open: "counts[ch] -= 1",
      openTime: 2,
      expected: "True",
      code: `def is_anagram(a, b):
    if len(a) != len(b):
        return False
    counts = {}
    for ch in a:
        counts[ch] = counts.get(ch, 0) + 1
    for ch in b:
        if counts.get(ch, 0) == 0:
            return False
        counts[ch] -= 1
    return True


print(is_anagram("listen", "silent"))
`,
    },
    {
      id: "two-sum",
      title: "Two sum",
      about: "Remembers each number's place, so one pass is enough.",
      time: "O(n)",
      space: "O(n)",
      open: "if need in seen:",
      expected: "[1, 4]",
      code: `def two_sum(nums, target):
    seen = {}
    for i, n in enumerate(nums):
        need = target - n
        if need in seen:
            return [seen[need], i]
        seen[n] = i
    return []


print(two_sum([11, 2, 15, 8, 7], 9))
`,
    },
  ],
};
