import { sorted } from "../purpose.js";

const range = (from, to) => (from === to ? `Index ${from} is` : `Indexes ${from} to ${to} are`);
const count = (n) => `${n} item${n === 1 ? "" : "s"}`;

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
      // Ruling out a half only makes sense if the list is in order.
      why: {
        search: {
          "left = 0": (at) => at.sure(at.items("nums").length) && "Start with the whole list, so left is the first index, 0.",
          "right = len(nums) - 1": (at) => at.sure(at.then("right") >= 0) && `right is the last index, ${at.then("right")}, so every number is still in play.`,
          "while left <= right:": (at) => {
            const [left, right] = [at.n("left"), at.n("right")];
            at.sure(sorted(at.numbers("nums")));
            if (!at.went()) return `There's nowhere left to look, so ${at.say("target")} isn't in the list.`;
            return left === right ? `Only index ${left} could still hold ${at.say("target")}, so check it.` : `Indexes ${left} to ${right} could still hold ${at.say("target")}, so keep looking.`;
          },
          "mid = (left + right) // 2": (at) => {
            const [left, right, mid] = [at.n("left"), at.n("right"), at.then("mid")];
            const exact = (left + right) / 2;
            return `Middle of ${left} and ${right} is ${exact === mid ? "" : `${exact}, which rounds down to `}index ${mid}, so mid = ${mid}.`;
          },
          "return mid": (at) => `${at.say("target")} is at index ${at.n("mid")}, so return ${at.n("mid")}.`,
          "if nums[mid] < target:": (at) => {
            const [here, target] = [at.n("nums[mid]"), at.n("target")];
            at.sure(sorted(at.numbers("nums")) && here !== target && at.went() === here < target);
            return `${here} is ${here < target ? "less" : "greater"} than ${target}, so ${target} can't be in the ${here < target ? "left" : "right"} half.`;
          },
          "left = mid + 1": (at) => at.sure(sorted(at.numbers("nums"))) && `Move left to ${at.then("left")}. ${range(0, at.n("mid"))} ruled out.`,
          "right = mid - 1": (at) => at.sure(sorted(at.numbers("nums"))) && `Move right to ${at.then("right")}. ${range(at.n("mid"), at.items("nums").length - 1)} ruled out.`,
          "return -1": (at) => at.sure(!at.numbers("nums").includes(at.n("target"))) && `${at.say("target")} isn't in the list, so return -1.`,
        },
      },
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
      why: {
        bubble_sort: {
          "end = len(nums) - 1": (at) => at.sure(at.then("end") > 0) && `The first pass goes all the way to the last index, ${at.then("end")}.`,
          "while end > 0:": (at) => {
            const first = at.n("end") === at.items("nums").length - 1;
            if (at.went()) return `Indexes 0 to ${at.n("end")} may still be out of order, so go through them${first ? "" : " again"}.`;
            at.sure(sorted(at.numbers("nums")));
            return "There's nothing left that could be out of order, so the list is sorted.";
          },
          "for j in range(end):": (at) => {
            if (at.turn() !== "end") return `Look at the neighbours at indexes ${at.then("j")} and ${at.then("j") + 1}.`;
            const [nums, end] = [at.numbers("nums"), at.n("end")];
            at.sure(nums[end] === Math.max(...nums.slice(0, end + 1)));
            return `That pass is over: ${at.name(at.items("nums")[end])}, the biggest from index 0 to ${end}, has reached index ${end}.`;
          },
          "if nums[j] > nums[j + 1]:": (at) => {
            const [a, b] = at.numbers("nums").slice(at.n("j"));
            const [x, y] = at.items("nums").slice(at.n("j")).map((v) => at.name(v));
            at.sure(b !== undefined && at.went() === a > b);
            if (a > b) return `${x} is greater than ${y}, so they're the wrong way round.`;
            if (a === b) return `${x} and ${y} are equal, so leave them alone.`;
            return `${x} is less than ${y}, so they're already the right way round.`;
          },
          "nums[j], nums[j + 1] = nums[j + 1], nums[j]": (at) => {
            const [a, b] = at.numbers("nums").slice(at.n("j"));
            const [x, y] = at.items("nums").slice(at.n("j")).map((v) => at.name(v));
            at.sure(a > b);
            return `Swap ${x} and ${y}, so the bigger one moves right.`;
          },
          "end -= 1": (at) => {
            const [nums, end] = [at.numbers("nums"), at.n("end")];
            const biggest = Math.max(...nums.slice(0, end + 1));
            at.sure(nums[end] === biggest && sorted(nums.slice(end)));
            const placed = `${at.name(at.items("nums")[end])} is in its final place`;
            return end === 1 ? `${placed}, and that leaves only index 0.` : `${placed}, so the next pass can stop at index ${end - 1}.`;
          },
          "return nums": (at) => at.sure(sorted(at.numbers("nums"))) && "Every number is in place, so return the sorted list.",
        },
      },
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
      why: {
        merge_sort: {
          "if len(nums) <= 1:": (at) => {
            const nums = at.items("nums");
            if (!nums.length) return "An empty list is already sorted.";
            return at.went() ? `${at.list(nums)} has only one item, so it's already sorted.` : `${at.list(nums)} has ${nums.length} items, so split it in two.`;
          },
          "return nums": (at) => at.sure(at.items("nums").length <= 1) && `Return ${at.list(at.items("nums"))} just as it is.`,
          "mid = len(nums) // 2": (at) => {
            const [size, mid] = [at.items("nums").length, at.then("mid")];
            return `Split the ${size} items in two: ${mid} on the left and ${size - mid} on the right.`;
          },
          "left = merge_sort(nums[:mid])": (at) => `Sort the left part first, by calling merge_sort on ${at.list(at.items("nums").slice(0, at.n("mid")))}.`,
          "right = merge_sort(nums[mid:])": (at) => `Now sort the right part, by calling merge_sort on ${at.list(at.items("nums").slice(at.n("mid")))}.`,
          "merged = []": (at) => at.sure(sorted(at.numbers("left")) && sorted(at.numbers("right"))) && "Both parts are sorted now, so start an empty list to merge them into.",
          "i = j = 0": (at) => at.sure(at.then("i") === 0 && at.then("j") === 0) && "Start at the front of both parts: i is the place in left, and j the place in right.",
          "while i < len(left) and j < len(right):": (at) => {
            if (at.went()) return "Both parts still have items, so compare the next one from each.";
            const gone = at.n("i") >= at.items("left").length ? "left" : "right";
            return `Everything in ${gone} has been used, so there's nothing left to compare.`;
          },
          "if left[i] <= right[j]:": (at) => {
            const [a, b] = [at.n("left[i]"), at.n("right[j]")];
            at.sure(at.went() === a <= b);
            if (a === b) return `Both parts have ${a} next, so take the one from left.`;
            return a < b ? `left has ${a} next and right has ${b}. ${a} is smaller, so it goes first.` : `left has ${a} next and right has ${b}. ${b} is smaller, so it goes first.`;
          },
          "merged.append(left[i])": (at) => `Take ${at.say("left[i]")} from left, which makes merged ${at.say("merged", true)}.`,
          "merged.append(right[j])": (at) => `Take ${at.say("right[j]")} from right, which makes merged ${at.say("merged", true)}.`,
          "i += 1": (at) => (at.then("i") === at.items("left").length ? "That was the last item in left." : `Move on to the next item in left, at index ${at.then("i")}.`),
          "j += 1": (at) => (at.then("j") === at.items("right").length ? "That was the last item in right." : `Move on to the next item in right, at index ${at.then("j")}.`),
          "return merged + left[i:] + right[j:]": (at) => {
            const rest = [...at.items("left").slice(at.n("i")), ...at.items("right").slice(at.n("j"))];
            at.returned();
            at.sure(rest.length && sorted([...at.numbers("merged"), ...rest.map((v) => (typeof v === "number" ? v : NaN))]));
            return `Add the ${count(rest.length)} left over, ${at.list(rest)}, to the end of merged, and return it all.`;
          },
        },
      },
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
