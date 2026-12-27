export default {
  group: "Recursion and backtracking",
  programs: [
    {
      id: "factorial",
      title: "Factorial",
      about: "Each call waits for the answer to a smaller one.",
      time: "O(n)",
      space: "O(n), for the calls waiting on the stack",
      open: "return 1",
      expected: "120",
      code: `def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)


print(factorial(5))
`,
    },
    {
      id: "hanoi",
      title: "Tower of Hanoi",
      about: "Moves the smaller discs out of the way, then the biggest, then back on top.",
      time: "O(2^n)",
      space: "O(n)",
      open: "pegs[end].append(pegs[start].pop())",
      openTime: 4,
      expected: "{'A': [], 'B': [], 'C': [3, 2, 1]}",
      code: `def move(count, start, spare, end):
    if count == 0:
        return
    move(count - 1, start, end, spare)
    pegs[end].append(pegs[start].pop())
    move(count - 1, spare, start, end)


pegs = {"A": [3, 2, 1], "B": [], "C": []}
move(3, "A", "B", "C")
print(pegs)
`,
    },
    {
      id: "subsets",
      title: "All subsets",
      about: "Tries each item both out and in.",
      time: "O(n * 2^n)",
      space: "O(n * 2^n), for the answers",
      open: "chosen.append(nums[i])",
      openTime: 4,
      expected: "[[], [3], [2], [2, 3], [1], [1, 3], [1, 2], [1, 2, 3]]",
      code: `def subsets(nums):
    out = []
    chosen = []

    def choose(i):
        if i == len(nums):
            out.append(chosen[:])
            return
        choose(i + 1)
        chosen.append(nums[i])
        choose(i + 1)
        chosen.pop()

    choose(0)
    return out


print(subsets([1, 2, 3]))
`,
    },
    {
      id: "permutations",
      title: "All permutations",
      about: "Puts each remaining item in the next place, then undoes it.",
      time: "O(n * n!)",
      space: "O(n * n!), for the answers",
      open: "nums[start], nums[i] = nums[i], nums[start]",
      openTime: 5,
      expected: "[[1, 2, 3], [1, 3, 2], [2, 1, 3], [2, 3, 1], [3, 2, 1], [3, 1, 2]]",
      code: `def permutations(nums):
    out = []

    def fill(start):
        if start == len(nums):
            out.append(nums[:])
            return
        for i in range(start, len(nums)):
            nums[start], nums[i] = nums[i], nums[start]
            fill(start + 1)
            nums[start], nums[i] = nums[i], nums[start]

    fill(0)
    return out


print(permutations([1, 2, 3]))
`,
    },
    {
      id: "n-queens",
      title: "N queens",
      about: "Places a queen in each row, and backs up when none fits.",
      time: "O(n!)",
      space: "O(n^2), for the board",
      open: "board[row][col] = \"Q\"",
      openTime: 4,
      expected: ". Q . .\n. . . Q\nQ . . .\n. . Q .",
      code: `size = 4
board = [["."] * size for _ in range(size)]
queens = []


def safe(row, col):
    return all(c != col and abs(c - col) != row - r for r, c in enumerate(queens))


def place(row):
    if row == size:
        return True
    for col in range(size):
        if safe(row, col):
            queens.append(col)
            board[row][col] = "Q"
            if place(row + 1):
                return True
            queens.pop()
            board[row][col] = "."
    return False


place(0)
for line in board:
    print(*line)
`,
    },
  ],
};
