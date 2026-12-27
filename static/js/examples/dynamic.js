export default {
  group: "Dynamic programming",
  programs: [
    {
      id: "knapsack",
      title: "Knapsack table",
      about: "Fills a table with the best value for each weight limit.",
      time: "O(items * limit)",
      space: "O(items * limit)",
      open: "best[i + 1][room] = max(best[i + 1][room], take)",
      openTime: 16,
      expected: "Best value: 9",
      code: `def knapsack(items, limit):
    best = [[0] * (limit + 1) for _ in range(len(items) + 1)]
    for i in range(len(items)):
        weight, value = items[i]
        for room in range(limit + 1):
            best[i + 1][room] = best[i][room]  # leave the item out
            if weight <= room:
                take = best[i][room - weight] + value
                best[i + 1][room] = max(best[i + 1][room], take)
    return best[-1][limit]


# Each item is (weight, value)
print("Best value:", knapsack([(1, 1), (3, 4), (4, 5), (5, 7)], 7))
`,
    },
    {
      id: "fibonacci",
      title: "Fibonacci with memory",
      about: "Saves each answer, so nothing is worked out twice.",
      time: "O(n)",
      space: "O(n)",
      open: "return memo[n]",
      openTime: 2,
      expected: "13",
      code: `def fib(n, memo):
    if n in memo:
        return memo[n]
    if n < 2:
        return n
    memo[n] = fib(n - 1, memo) + fib(n - 2, memo)
    return memo[n]


print(fib(7, {}))
`,
    },
    {
      id: "coin-change",
      title: "Fewest coins",
      about: "The best for each amount builds on the best for smaller ones.",
      time: "O(coins * amount)",
      space: "O(amount)",
      open: "best[total] = min(best[total], best[total - coin] + 1)",
      openTime: 8,
      expected: "2",
      code: `def fewest_coins(coins, amount):
    best = [0] + [amount + 1] * amount
    for total in range(1, amount + 1):
        for coin in coins:
            if coin <= total:
                best[total] = min(best[total], best[total - coin] + 1)
    return best[amount] if best[amount] <= amount else -1


print(fewest_coins([1, 3, 4], 6))
`,
    },
    {
      id: "lcs",
      title: "Longest common subsequence",
      about: "Compares every pair of positions, building on shorter pieces.",
      time: "O(n * m)",
      space: "O(n * m)",
      open: "table[i + 1][j + 1] = table[i][j] + 1",
      openTime: 5,
      expected: "3",
      code: `def common_subsequence(a, b):
    table = [[0] * (len(b) + 1) for _ in range(len(a) + 1)]
    for i in range(len(a)):
        for j in range(len(b)):
            if a[i] == b[j]:
                table[i + 1][j + 1] = table[i][j] + 1
            else:
                table[i + 1][j + 1] = max(table[i][j + 1], table[i + 1][j])
    return table[-1][-1]


print(common_subsequence("ABCBD", "BDCAB"))
`,
    },
    {
      id: "lis",
      title: "Longest increasing subsequence",
      about: "The longest run ending at each number builds on smaller ones before it.",
      time: "O(n^2)",
      space: "O(n)",
      open: "lengths[i] = max(lengths[i], lengths[j] + 1)",
      openTime: 4,
      expected: "4",
      code: `def longest_increasing(nums):
    lengths = [1] * len(nums)
    for i in range(len(nums)):
        for j in range(i):
            if nums[j] < nums[i]:
                lengths[i] = max(lengths[i], lengths[j] + 1)
    return max(lengths)


print(longest_increasing([10, 9, 2, 5, 3, 7, 8]))
`,
    },
  ],
};
