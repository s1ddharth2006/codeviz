export default {
  group: "Searching and sorting",
  programs: [
    {
      id: "binary-search",
      title: "Binary search",
      about: "Halves the part left to search each time.",
      time: "O(log n)",
      space: "O(1)",
      open: "mid = (left + right) // 2",
      expected: "Found at index 8",
      code: `def search(nums, target):
    left = 0
    right = len(nums) - 1
    while left <= right:
        mid = (left + right) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            left = mid + 1
        else:
            right = mid - 1
    return -1


numbers = [2, 5, 8, 12, 16, 23, 38, 45, 56, 72, 91]
print("Found at index", search(numbers, 56))
`,
    },
    {
      id: "bubble-sort",
      title: "Bubble sort",
      about: "Swaps neighbours until the biggest reaches the end.",
      time: "O(n^2)",
      space: "O(1)",
      open: "nums[j], nums[j + 1] = nums[j + 1], nums[j]",
      expected: "[1, 2, 5, 6, 9]",
      code: `def bubble_sort(nums):
    end = len(nums) - 1
    while end > 0:
        for j in range(end):
            if nums[j] > nums[j + 1]:
                nums[j], nums[j + 1] = nums[j + 1], nums[j]
        end -= 1
    return nums


print(bubble_sort([6, 2, 9, 1, 5]))
`,
    },
    {
      id: "insertion-sort",
      title: "Insertion sort",
      about: "Slides each number left until it's in place.",
      time: "O(n^2)",
      space: "O(1)",
      open: "nums[j + 1] = nums[j]",
      openTime: 3,
      expected: "[1, 2, 5, 6, 9]",
      code: `def insertion_sort(nums):
    for i in range(1, len(nums)):
        current = nums[i]
        j = i - 1
        while j >= 0 and nums[j] > current:
            nums[j + 1] = nums[j]
            j -= 1
        nums[j + 1] = current
    return nums


print(insertion_sort([6, 2, 9, 1, 5]))
`,
    },
    {
      id: "selection-sort",
      title: "Selection sort",
      about: "Finds the smallest number left and swaps it into place.",
      time: "O(n^2)",
      space: "O(1)",
      open: "if nums[j] < nums[smallest]:",
      openTime: 4,
      expected: "[1, 2, 5, 6, 9]",
      code: `def selection_sort(nums):
    for i in range(len(nums) - 1):
        smallest = i
        for j in range(i + 1, len(nums)):
            if nums[j] < nums[smallest]:
                smallest = j
        nums[i], nums[smallest] = nums[smallest], nums[i]
    return nums


print(selection_sort([6, 2, 9, 1, 5]))
`,
    },
    {
      id: "merge-sort",
      title: "Merge sort",
      about: "Splits the list in half, sorts each half, then merges them.",
      time: "O(n log n)",
      space: "O(n)",
      open: "if left[i] <= right[j]:",
      openTime: 8,
      expected: "[1, 2, 3, 5, 6, 9]",
      code: `def merge_sort(nums):
    if len(nums) <= 1:
        return nums
    mid = len(nums) // 2
    left = merge_sort(nums[:mid])
    right = merge_sort(nums[mid:])

    merged = []
    i = j = 0
    while i < len(left) and j < len(right):
        if left[i] <= right[j]:
            merged.append(left[i])
            i += 1
        else:
            merged.append(right[j])
            j += 1
    return merged + left[i:] + right[j:]


print(merge_sort([6, 2, 9, 1, 5, 3]))
`,
    },
    {
      id: "quick-sort",
      title: "Quick sort",
      about: "Puts smaller numbers left of a pivot, then sorts each side.",
      time: "O(n log n) on average, O(n^2) at worst",
      space: "O(log n) on average, O(n) at worst",
      open: "if nums[i] < pivot:",
      openTime: 4,
      expected: "[1, 2, 5, 6, 8, 9]",
      code: `def quick_sort(nums, low, high):
    if low >= high:
        return
    pivot = nums[high]
    edge = low
    for i in range(low, high):
        if nums[i] < pivot:
            nums[i], nums[edge] = nums[edge], nums[i]
            edge += 1
    nums[edge], nums[high] = nums[high], nums[edge]
    quick_sort(nums, low, edge - 1)
    quick_sort(nums, edge + 1, high)


numbers = [6, 2, 9, 1, 8, 5]
quick_sort(numbers, 0, len(numbers) - 1)
print(numbers)
`,
    },
    {
      id: "heap-sort",
      title: "Heap sort",
      about: "Builds a heap with the biggest on top, then moves the top to the end.",
      time: "O(n log n)",
      space: "O(1)",
      open: "heap[i], heap[biggest] = heap[biggest], heap[i]",
      openTime: 3,
      expected: "[2, 4, 5, 7, 8, 9]",
      code: `def sift_down(heap, i, size):
    while True:
        biggest = i
        for child in (2 * i + 1, 2 * i + 2):
            if child < size and heap[child] > heap[biggest]:
                biggest = child
        if biggest == i:
            return
        # Swap with the bigger child, and carry on from there
        heap[i], heap[biggest] = heap[biggest], heap[i]
        i = biggest


def heap_sort(heap):
    for i in range(len(heap) // 2 - 1, -1, -1):
        sift_down(heap, i, len(heap))
    for end in range(len(heap) - 1, 0, -1):
        heap[0], heap[end] = heap[end], heap[0]
        sift_down(heap, 0, end)


heap = [4, 9, 2, 7, 5, 8]
heap_sort(heap)
print(heap)
`,
    },
    {
      id: "linear-search",
      title: "Linear search",
      about: "Looks at each item in turn. Works on unsorted lists.",
      time: "O(n)",
      space: "O(1)",
      open: "if nums[i] == target:",
      openTime: 3,
      expected: "Found at index 4",
      code: `def search(nums, target):
    for i in range(len(nums)):
        if nums[i] == target:
            return i
    return -1


print("Found at index", search([7, 3, 9, 4, 12, 5], 12))
`,
    },
    {
      id: "counting-sort",
      title: "Counting sort",
      about: "Counts how often each number appears, without comparing any.",
      time: "O(n + k), where k is the biggest number",
      space: "O(n + k)",
      open: "out.append(value)",
      openTime: 4,
      expected: "[0, 1, 1, 2, 3, 4, 4]",
      code: `def counting_sort(nums):
    counts = [0] * (max(nums) + 1)
    for n in nums:
        counts[n] += 1
    out = []
    for value in range(len(counts)):
        for _ in range(counts[value]):
            out.append(value)
    return out


print(counting_sort([4, 1, 3, 1, 4, 0, 2]))
`,
    },
  ],
};
