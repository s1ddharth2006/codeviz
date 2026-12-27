"""Programs in many people's styles, with every form of the right time and space.

test_complexity.py checks the guesses for them. They came in three rounds, each
answered before the guesser had seen it. On the last round's first try it got 26 of
30 times and 25 of 30 spaces right, which is a fair idea of how it does on new code.
The ones at the end came later, from a bug report.
"""

CASES = []


def add(name, time, space, code):
    options = lambda x: x if isinstance(x, tuple) else (x,)
    CASES.append((name, options(time), options(space), code.strip("\n") + "\n"))


N, N1, L, NL, N2 = "O(n)", "O(1)", "O(log n)", "O(n log n)", "O(n^2)"

add("contains duplicate set", N, N, "class Solution:\n    def containsDuplicate(self, nums):\n        return len(set(nums)) != len(nums)")
add("contains duplicate brute", N2, N1, "def dup(a):\n    n = len(a)\n    for i in range(n):\n        for j in range(i + 1, n):\n            if a[i] == a[j]:\n                return True\n    return False")
add("in list inside loop", N2, N, "def unique(items):\n    out = []\n    for x in items:\n        if x not in out:\n            out.append(x)\n    return out")
add("three sum", N2, (N, N2), "class Solution:\n    def threeSum(self, nums):\n        nums.sort()\n        res = []\n        for i in range(len(nums) - 2):\n            if i > 0 and nums[i] == nums[i - 1]:\n                continue\n            l, r = i + 1, len(nums) - 1\n            while l < r:\n                s = nums[i] + nums[l] + nums[r]\n                if s < 0:\n                    l += 1\n                elif s > 0:\n                    r -= 1\n                else:\n                    res.append([nums[i], nums[l], nums[r]])\n                    l += 1\n                    r -= 1\n        return res")
add("longest substring window", N, N, "def longest(s):\n    seen = set()\n    left = best = 0\n    for right in range(len(s)):\n        while s[right] in seen:\n            seen.remove(s[left])\n            left += 1\n        seen.add(s[right])\n        best = max(best, right - left + 1)\n    return best")
add("naive fib", "O(2^n)", N, "def fib(n):\n    return n if n < 2 else fib(n - 1) + fib(n - 2)\nprint(fib(10))")
add("cached fib", N, N, "from functools import lru_cache\n@lru_cache(maxsize=None)\ndef fib(n):\n    if n < 2:\n        return n\n    return fib(n - 1) + fib(n - 2)\nprint(fib(30))")
add("iterative fib", N, N1, "n = 20\na, b = 0, 1\nfor _ in range(n):\n    a, b = b, a + b\nprint(a)")
add("recursive binary search", L, L, "def bs(arr, lo, hi, x):\n    if lo > hi:\n        return -1\n    mid = (lo + hi) // 2\n    if arr[mid] == x:\n        return mid\n    if arr[mid] > x:\n        return bs(arr, lo, mid - 1, x)\n    return bs(arr, mid + 1, hi, x)\ndata = [1, 3, 5, 7, 9]\nprint(bs(data, 0, len(data) - 1, 7))")
add("quick sort comprehensions", "O(n log n) on average, O(n^2) at worst", (N, NL), "def qs(arr):\n    if len(arr) <= 1:\n        return arr\n    pivot = arr[len(arr) // 2]\n    left = [x for x in arr if x < pivot]\n    middle = [x for x in arr if x == pivot]\n    right = [x for x in arr if x > pivot]\n    return qs(left) + middle + qs(right)\nprint(qs([3, 6, 1, 8, 2]))")
add("merge sort in place", NL, N, "def merge_sort(arr):\n    if len(arr) > 1:\n        m = len(arr) // 2\n        L = arr[:m]\n        R = arr[m:]\n        merge_sort(L)\n        merge_sort(R)\n        i = j = k = 0\n        while i < len(L) and j < len(R):\n            if L[i] < R[j]:\n                arr[k] = L[i]\n                i += 1\n            else:\n                arr[k] = R[j]\n                j += 1\n            k += 1\n        while i < len(L):\n            arr[k] = L[i]\n            i += 1\n            k += 1\n        while j < len(R):\n            arr[k] = R[j]\n            j += 1\n            k += 1\nmerge_sort([4, 2, 7, 1])")
add("matrix multiply", ("O(n^3)", "O(n * m * k)"), (N2, "O(n * m)"), "def mul(a, b):\n    n = len(a)\n    c = [[0] * n for _ in range(n)]\n    for i in range(n):\n        for j in range(n):\n            for k in range(n):\n                c[i][j] += a[i][k] * b[k][j]\n    return c")
add("matrix transpose", "O(n * m)", "O(n * m)", "def transpose(matrix):\n    rows, cols = len(matrix), len(matrix[0])\n    out = [[0] * rows for _ in range(cols)]\n    for r in range(rows):\n        for c in range(cols):\n            out[c][r] = matrix[r][c]\n    return out")
add("is prime sqrt", "O(√n)", N1, "def is_prime(n):\n    if n < 2:\n        return False\n    i = 2\n    while i * i <= n:\n        if n % i == 0:\n            return False\n        i += 1\n    return True\nprint(is_prime(97))")
add("count digits", L, N1, "num = 12345\ncount = 0\nwhile num > 0:\n    num //= 10\n    count += 1\nprint(count)")
add("fast power", L, L, "def power(x, n):\n    if n == 0:\n        return 1\n    half = power(x, n // 2)\n    return half * half if n % 2 == 0 else half * half * x\nprint(power(2, 10))")
add("group anagrams", ("O(n * m log m)",), ("O(n * m)", N), "from collections import defaultdict\ndef groupAnagrams(strs):\n    groups = defaultdict(list)\n    for word in strs:\n        key = ''.join(sorted(word))\n        groups[key].append(word)\n    return list(groups.values())")
add("top k with heap", (NL, "O(n log n + m log n)"), (N, "O(n + m)"), "import heapq\nfrom collections import Counter\ndef topK(nums, k):\n    count = Counter(nums)\n    heap = []\n    for num, c in count.items():\n        heapq.heappush(heap, (-c, num))\n    return [heapq.heappop(heap)[1] for _ in range(k)]")
add("bfs shortest path grid", "O(n * m)", "O(n * m)", "from collections import deque\ndef shortest(grid):\n    n, m = len(grid), len(grid[0])\n    q = deque([(0, 0, 0)])\n    seen = {(0, 0)}\n    while q:\n        r, c, d = q.popleft()\n        if (r, c) == (n - 1, m - 1):\n            return d\n        for dr, dc in [(0, 1), (1, 0), (0, -1), (-1, 0)]:\n            nr, nc = r + dr, c + dc\n            if 0 <= nr < n and 0 <= nc < m and grid[nr][nc] == 0 and (nr, nc) not in seen:\n                seen.add((nr, nc))\n                q.append((nr, nc, d + 1))\n    return -1")
add("connected components", "O(V + E)", "O(V)", "def components(adj):\n    visited = set()\n    count = 0\n    def dfs(u):\n        visited.add(u)\n        for v in adj[u]:\n            if v not in visited:\n                dfs(v)\n    for node in adj:\n        if node not in visited:\n            dfs(node)\n            count += 1\n    return count")
add("dfs set param", "O(V + E)", "O(V)", "graph = {'A': ['B'], 'B': ['A']}\nvisited = set()\ndef dfs(visited, graph, node):\n    if node not in visited:\n        print(node)\n        visited.add(node)\n        for neighbour in graph[node]:\n            dfs(visited, graph, neighbour)\ndfs(visited, graph, 'A')")
add("max depth", N, "O(h)", "class Solution:\n    def maxDepth(self, root):\n        if not root:\n            return 0\n        l = self.maxDepth(root.left)\n        r = self.maxDepth(root.right)\n        return max(l, r) + 1")
add("invert tree", N, "O(h)", "def invertTree(root):\n    if root:\n        root.left, root.right = invertTree(root.right), invertTree(root.left)\n    return root")
add("reverse list recursive", N, N, "def reverseList(head):\n    if head is None or head.next is None:\n        return head\n    p = reverseList(head.next)\n    head.next.next = head\n    head.next = None\n    return p")
add("climb stairs dp", N, N, "def climbStairs(n):\n    dp = [0] * (n + 1)\n    dp[0] = dp[1] = 1\n    for i in range(2, n + 1):\n        dp[i] = dp[i - 1] + dp[i - 2]\n    return dp[n]\nprint(climbStairs(5))")
add("house robber", N, N1, "def rob(nums):\n    prev, cur = 0, 0\n    for n in nums:\n        prev, cur = cur, max(cur, prev + n)\n    return cur")
add("lcs memo recursion", "O(n * m)", "O(n * m)", "def lcs(a, b):\n    memo = {}\n    def go(i, j):\n        if i == len(a) or j == len(b):\n            return 0\n        if (i, j) in memo:\n            return memo[(i, j)]\n        if a[i] == b[j]:\n            memo[(i, j)] = 1 + go(i + 1, j + 1)\n        else:\n            memo[(i, j)] = max(go(i + 1, j), go(i, j + 1))\n        return memo[(i, j)]\n    return go(0, 0)")
add("edit distance plain recursion", ("O(3^n)", "O(3^n * 3^m)", "O(3^(n + m))"), ("O(n + m)", N), "def dist(a, b, i, j):\n    if i == 0:\n        return j\n    if j == 0:\n        return i\n    if a[i - 1] == b[j - 1]:\n        return dist(a, b, i - 1, j - 1)\n    return 1 + min(dist(a, b, i - 1, j), dist(a, b, i, j - 1), dist(a, b, i - 1, j - 1))")
add("permutations with used", ("O(n * n!)",), ("O(n * n!)",), "def permute(nums):\n    res = []\n    def backtrack(path):\n        if len(path) == len(nums):\n            res.append(path[:])\n            return\n        for x in nums:\n            if x in path:\n                continue\n            path.append(x)\n            backtrack(path)\n            path.pop()\n    backtrack([])\n    return res")
add("subsets with start", ("O(n * 2^n)",), ("O(n * 2^n)",), "def subsets(nums):\n    res = []\n    def dfs(start, path):\n        res.append(path[:])\n        for i in range(start, len(nums)):\n            path.append(nums[i])\n            dfs(i + 1, path)\n            path.pop()\n    dfs(0, [])\n    return res")
add("reverse string loop", (N, N2), N, "text = 'hello'\nout = ''\nfor ch in text:\n    out = ch + out\nprint(out)")
add("word count", N, N, "text = 'the cat the dog'\ncounts = {}\nfor word in text.split():\n    counts[word] = counts.get(word, 0) + 1\nprint(counts)")
add("sum of list", N, N1, "nums = [1, 2, 3]\nprint(sum(nums))")
add("hello", N1, N1, "print('hello')\nx = 5\ny = x * 2\nprint(y)")
add("nested triangle print", N2, N1, "n = 5\nfor i in range(1, n + 1):\n    for j in range(i):\n        print('*', end='')\n    print()")
add("pop zero queue", N2, (N, N1), "def drain(items):\n    total = 0\n    while items:\n        total += items.pop(0)\n    return total")
add("two sum sorted copy", NL, N, "def pairs(nums, k):\n    s = sorted(nums)\n    i, j = 0, len(s) - 1\n    while i < j:\n        t = s[i] + s[j]\n        if t == k:\n            return True\n        elif t < k:\n            i += 1\n        else:\n            j -= 1\n    return False")
add("rotate by slicing", N, N, "def rotate(nums, k):\n    k = k % len(nums)\n    return nums[-k:] + nums[:-k]")
add("linked list class append", (N,), (N, N1), "class Node:\n    def __init__(self, data):\n        self.data = data\n        self.next = None\nclass LinkedList:\n    def __init__(self):\n        self.head = None\n    def append(self, data):\n        new = Node(data)\n        if not self.head:\n            self.head = new\n            return\n        last = self.head\n        while last.next:\n            last = last.next\n        last.next = new")
add("dijkstra compact", "O((V + E) log V)", ("O(V + E)", "O(V)"), "import heapq\ndef dijkstra(graph, src):\n    dist = {v: float('inf') for v in graph}\n    dist[src] = 0\n    pq = [(0, src)]\n    while pq:\n        d, u = heapq.heappop(pq)\n        if d > dist[u]:\n            continue\n        for v, w in graph[u]:\n            nd = d + w\n            if nd < dist[v]:\n                dist[v] = nd\n                heapq.heappush(pq, (nd, v))\n    return dist")
add("kadane compact", N, N, "class Solution:\n    def maxSubArray(self, nums):\n        cur = best = nums[0]\n        for x in nums[1:]:\n            cur = max(x, cur + x)\n            best = max(best, cur)\n        return best")
add("bisect in loop", NL, N, "import bisect\ndef lis(nums):\n    tails = []\n    for x in nums:\n        i = bisect.bisect_left(tails, x)\n        if i == len(tails):\n            tails.append(x)\n        else:\n            tails[i] = x\n    return len(tails)")
add("bubble with flag", N2, N1, "arr = [5, 1, 4, 2, 8]\nn = len(arr)\nfor i in range(n):\n    swapped = False\n    for j in range(0, n - i - 1):\n        if arr[j] > arr[j + 1]:\n            arr[j], arr[j + 1] = arr[j + 1], arr[j]\n            swapped = True\n    if not swapped:\n        break\nprint(arr)")
add("valid bst", N, "O(h)", "def isValid(node, low=float('-inf'), high=float('inf')):\n    if not node:\n        return True\n    if not low < node.val < high:\n        return False\n    return isValid(node.left, low, node.val) and isValid(node.right, node.val, high)")
add("level order lists", N, N, "def levels(root):\n    if not root:\n        return []\n    out, level = [], [root]\n    while level:\n        out.append([n.val for n in level])\n        nxt = []\n        for n in level:\n            if n.left:\n                nxt.append(n.left)\n            if n.right:\n                nxt.append(n.right)\n        level = nxt\n    return out")
add("coin change memo", "O(n * m)", ("O(n)", "O(m)"), "def coinChange(coins, amount):\n    memo = {}\n    def solve(left):\n        if left == 0:\n            return 0\n        if left < 0:\n            return float('inf')\n        if left in memo:\n            return memo[left]\n        best = float('inf')\n        for c in coins:\n            best = min(best, 1 + solve(left - c))\n        memo[left] = best\n        return best\n    return solve(amount)")
add("islands bfs", "O(n * m)", "O(n * m)", "from collections import deque\nclass Solution:\n    def numIslands(self, grid):\n        R, C = len(grid), len(grid[0])\n        seen = set()\n        total = 0\n        for r in range(R):\n            for c in range(C):\n                if grid[r][c] == '1' and (r, c) not in seen:\n                    total += 1\n                    q = deque([(r, c)])\n                    seen.add((r, c))\n                    while q:\n                        x, y = q.popleft()\n                        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):\n                            a, b = x + dx, y + dy\n                            if 0 <= a < R and 0 <= b < C and grid[a][b] == '1' and (a, b) not in seen:\n                                seen.add((a, b))\n                                q.append((a, b))\n        return total")
add("flood fill", "O(n * m)", "O(n * m)", "def fill(image, r, c, colour):\n    old = image[r][c]\n    if old == colour:\n        return image\n    def go(r, c):\n        if r < 0 or c < 0 or r >= len(image) or c >= len(image[0]) or image[r][c] != old:\n            return\n        image[r][c] = colour\n        for dr, dc in [(1, 0), (-1, 0), (0, 1), (0, -1)]:\n            go(r + dr, c + dc)\n    go(r, c)\n    return image")
add("topological dfs", "O(V + E)", "O(V)", "def topo(graph):\n    seen, order = set(), []\n    def visit(n):\n        if n in seen:\n            return\n        seen.add(n)\n        for m in graph.get(n, []):\n            visit(m)\n        order.append(n)\n    for n in graph:\n        visit(n)\n    return order[::-1]")
add("union find class", (N1, L), N, "class DSU:\n    def __init__(self, n):\n        self.p = list(range(n))\n    def find(self, x):\n        if self.p[x] != x:\n            self.p[x] = self.find(self.p[x])\n        return self.p[x]\n    def union(self, a, b):\n        self.p[self.find(a)] = self.find(b)")
add("gcd recursive", L, L, "def gcd(a, b):\n    return a if b == 0 else gcd(b, a % b)\nprint(gcd(48, 18))")
add("sum digits recursive", L, L, "def digits(n):\n    if n < 10:\n        return n\n    return n % 10 + digits(n // 10)\nprint(digits(98765))")
add("merge intervals", NL, N, "def merge(intervals):\n    intervals.sort(key=lambda x: x[0])\n    out = [intervals[0]]\n    for s, e in intervals[1:]:\n        if s <= out[-1][1]:\n            out[-1][1] = max(out[-1][1], e)\n        else:\n            out.append([s, e])\n    return out")
add("sliding window max", N, (N, "O(n + m)"), "from collections import deque\ndef maxWindow(nums, k):\n    dq, out = deque(), []\n    for i, x in enumerate(nums):\n        while dq and nums[dq[-1]] <= x:\n            dq.pop()\n        dq.append(i)\n        if dq[0] <= i - k:\n            dq.popleft()\n        if i >= k - 1:\n            out.append(nums[dq[0]])\n    return out")
add("palindromic substrings", N2, N1, "def countSubstrings(s):\n    count = 0\n    for centre in range(len(s)):\n        l = r = centre\n        while l >= 0 and r < len(s) and s[l] == s[r]:\n            count += 1\n            l -= 1\n            r += 1\n    return count")
add("longest palindrome brute", "O(n^3)", N, "def longest(s):\n    best = ''\n    for i in range(len(s)):\n        for j in range(i, len(s)):\n            piece = s[i:j + 1]\n            if piece == piece[::-1] and len(piece) > len(best):\n                best = piece\n    return best")
add("pascal", N2, N2, "def pascal(n):\n    rows = []\n    for i in range(n):\n        row = [1] * (i + 1)\n        for j in range(1, i):\n            row[j] = rows[i - 1][j - 1] + rows[i - 1][j]\n        rows.append(row)\n    return rows\nprint(pascal(5))")
add("binary search on answer", ("O(n log m)",), N1, "def minSpeed(piles, h):\n    lo, hi = 1, max(piles)\n    while lo < hi:\n        mid = (lo + hi) // 2\n        hours = 0\n        for p in piles:\n            hours += (p + mid - 1) // mid\n        if hours <= h:\n            hi = mid\n        else:\n            lo = mid + 1\n    return lo")
add("majority vote", N, N1, "def majority(nums):\n    cand, count = None, 0\n    for x in nums:\n        if count == 0:\n            cand = x\n        count += 1 if x == cand else -1\n    return cand")
add("move zeroes", N, N1, "def moveZeroes(nums):\n    slot = 0\n    for i in range(len(nums)):\n        if nums[i] != 0:\n            nums[slot], nums[i] = nums[i], nums[slot]\n            slot += 1")
add("product except self", N, N, "def product(nums):\n    n = len(nums)\n    left = [1] * n\n    right = [1] * n\n    for i in range(1, n):\n        left[i] = left[i - 1] * nums[i - 1]\n    for i in range(n - 2, -1, -1):\n        right[i] = right[i + 1] * nums[i + 1]\n    return [a * b for a, b in zip(left, right)]")
add("string compress", N, N, "def compress(s):\n    parts = []\n    i = 0\n    while i < len(s):\n        j = i\n        while j < len(s) and s[j] == s[i]:\n            j += 1\n        parts.append(s[i] + str(j - i))\n        i = j\n    return ''.join(parts)")
add("spiral matrix", "O(n * m)", ("O(n * m)",), "def spiral(matrix):\n    out = []\n    top, bottom = 0, len(matrix) - 1\n    left, right = 0, len(matrix[0]) - 1\n    while top <= bottom and left <= right:\n        for c in range(left, right + 1):\n            out.append(matrix[top][c])\n        top += 1\n        for r in range(top, bottom + 1):\n            out.append(matrix[r][right])\n        right -= 1\n        if top <= bottom:\n            for c in range(right, left - 1, -1):\n                out.append(matrix[bottom][c])\n            bottom -= 1\n        if left <= right:\n            for r in range(bottom, top - 1, -1):\n                out.append(matrix[r][left])\n            left += 1\n    return out")
add("dfs on children", N, "O(h)", "class Node:\n    def __init__(self, val, children=None):\n        self.val = val\n        self.children = children or []\ndef total(node):\n    s = node.val\n    for child in node.children:\n        s += total(child)\n    return s\nprint(total(Node(1, [Node(2), Node(3)])))")
add("combination sum", ("O(2^n)", "O(2^m)", "O(n * 2^n)", "O(m^n)"), ("O(2^n)", "O(n * 2^n)", "O(n)", "O(2^m)"), "def combos(nums, target):\n    out = []\n    def go(start, left, path):\n        if left == 0:\n            out.append(list(path))\n            return\n        for i in range(start, len(nums)):\n            if nums[i] <= left:\n                path.append(nums[i])\n                go(i, left - nums[i], path)\n                path.pop()\n    go(0, target, [])\n    return out")
add("all pairs dict", N2, N2, "def pairs(names):\n    table = {}\n    for a in names:\n        for b in names:\n            table[(a, b)] = 0\n    return table")
add("intersection sets", ("O(n + m)",), ("O(n + m)",), "def common(a, b):\n    return list(set(a) & set(b))")
add("intersection lists", ("O(n * m)",), ("O(n)", "O(m)"), "def common(a, b):\n    out = []\n    for x in a:\n        if x in b:\n            out.append(x)\n    return out")
add("min stack class", N1, N, "class MinStack:\n    def __init__(self):\n        self.stack = []\n        self.mins = []\n    def push(self, x):\n        self.stack.append(x)\n        if not self.mins or x <= self.mins[-1]:\n            self.mins.append(x)\n    def pop(self):\n        if self.stack.pop() == self.mins[-1]:\n            self.mins.pop()\n    def top(self):\n        return self.stack[-1]")
add("quickselect", ("O(n) on average, O(n^2) at worst",), "O(log n) on average, O(n) at worst", "def select(a, lo, hi, k):\n    pivot = a[hi]\n    p = lo\n    for i in range(lo, hi):\n        if a[i] < pivot:\n            a[i], a[p] = a[p], a[i]\n            p += 1\n    a[p], a[hi] = a[hi], a[p]\n    if p == k:\n        return a[p]\n    if p < k:\n        return select(a, p + 1, hi, k)\n    return select(a, lo, p - 1, k)\nnums = [7, 2, 9, 4]\nprint(select(nums, 0, len(nums) - 1, 2))")
add("lca bst", ("O(h)",), N1, "def lca(root, p, q):\n    while root:\n        if p.val < root.val and q.val < root.val:\n            root = root.left\n        elif p.val > root.val and q.val > root.val:\n            root = root.right\n        else:\n            return root")
add("iterative inorder", N, (N, "O(h)", "O(n + h)"), "def inorder(root):\n    out, stack = [], []\n    node = root\n    while node or stack:\n        while node:\n            stack.append(node)\n            node = node.left\n        node = stack.pop()\n        out.append(node.val)\n        node = node.right\n    return out")
add("fizzbuzz", N, N1, "for i in range(1, 101):\n    if i % 15 == 0:\n        print('FizzBuzz')\n    elif i % 3 == 0:\n        print('Fizz')\n    else:\n        print(i)")
add("times table", N2, N1, "size = 10\nfor a in range(1, size + 1):\n    for b in range(1, size + 1):\n        print(a * b, end=' ')\n    print()")
add("primes trial division", ("O(n√n)", "O(n * √n)"), N, "limit = 50\nfound = []\nfor n in range(2, limit):\n    for d in range(2, int(n ** 0.5) + 1):\n        if n % d == 0:\n            break\n    else:\n        found.append(n)\nprint(found)")
add("has path sum", N, "O(h)", "class Solution:\n    def hasPathSum(self, root, target):\n        if not root:\n            return False\n        if not root.left and not root.right:\n            return root.val == target\n        return self.hasPathSum(root.left, target - root.val) or self.hasPathSum(root.right, target - root.val)")
add("word break", ("O(n^3)", "O(n^2)", "O(n^2 + m)", "O(n^3 + m)"), ("O(n)", "O(n + m)"), "def wordBreak(s, words):\n    words = set(words)\n    ok = [True] + [False] * len(s)\n    for i in range(1, len(s) + 1):\n        for j in range(i):\n            if ok[j] and s[j:i] in words:\n                ok[i] = True\n                break\n    return ok[-1]")
add("bank account", N1, (N1,), "class Account:\n    def __init__(self, owner):\n        self.owner = owner\n        self.balance = 0\n    def deposit(self, amount):\n        self.balance += amount\n        return self.balance\na = Account('Ada')\na.deposit(50)\nprint(a.balance)")
add("heapsort heapq", NL, N, "import heapq\ndef heapsort(items):\n    h = list(items)\n    heapq.heapify(h)\n    return [heapq.heappop(h) for _ in range(len(h))]")
add("floyd warshall dict", ("O(V^3)", "O(n^3)"), ("O(V^2)", "O(n^2)", "O(1)"), "def floyd(dist):\n    nodes = range(len(dist))\n    for k in nodes:\n        for i in nodes:\n            for j in nodes:\n                dist[i][j] = min(dist[i][j], dist[i][k] + dist[k][j])\n    return dist")
add("bfs with list queue", "O(V^2)", "O(V)", "graph = {'5': ['3', '7'], '3': ['2', '4'], '7': ['8'], '2': [], '4': ['8'], '8': []}\nvisited = []\nqueue = []\ndef bfs(visited, graph, node):\n    visited.append(node)\n    queue.append(node)\n    while queue:\n        m = queue.pop(0)\n        print(m, end=' ')\n        for neighbour in graph[m]:\n            if neighbour not in visited:\n                visited.append(neighbour)\n                queue.append(neighbour)\nbfs(visited, graph, '5')")
add("delete middle node", N, N1, "def deleteMiddle(head):\n    if not head.next:\n        return None\n    slow, fast, prev = head, head, None\n    while fast and fast.next:\n        prev = slow\n        slow = slow.next\n        fast = fast.next.next\n    prev.next = slow.next\n    return head")
add("max in list", N, N1, "def biggest(xs):\n    m = xs[0]\n    for x in xs:\n        if x > m:\n            m = x\n    return m\nprint(biggest([3, 8, 2]))")
add("reverse in place", N, N1, "def rev(a):\n    s, e = 0, len(a) - 1\n    while s < e:\n        a[s], a[e] = a[e], a[s]\n        s += 1\n        e -= 1\n    return a")
add("factorial loop", N, N1, "n = 6\nresult = 1\nwhile n > 1:\n    result *= n\n    n -= 1\nprint(result)")
add("pairs with sum hash", N, N, "def count_pairs(arr, k):\n    seen = {}\n    ans = 0\n    for a in arr:\n        ans += seen.get(k - a, 0)\n        seen[a] = seen.get(a, 0) + 1\n    return ans")
add("triple nested", "O(n^3)", N1, "def triplets(a):\n    c = 0\n    for i in a:\n        for j in a:\n            for k in a:\n                if i + j + k == 0:\n                    c += 1\n    return c")
add("two loops in a row", N, N1, "def f(xs):\n    t = 0\n    for x in xs:\n        t += x\n    for x in xs:\n        t -= 1\n    return t")
add("matrix sum rows", "O(n * m)", N1, "grid = [[1, 2], [3, 4]]\ntotal = 0\nfor row in grid:\n    for cell in row:\n        total += cell\nprint(total)")
add("sort then scan", NL, N, "def has_dup(nums):\n    nums = sorted(nums)\n    for i in range(1, len(nums)):\n        if nums[i] == nums[i - 1]:\n            return True\n    return False")
add("sort inside loop", ("O(n^2 log n)",), N, "def slow(nums):\n    out = 0\n    for i in range(len(nums)):\n        s = sorted(nums)\n        out += s[0]\n    return out")
add("binary to decimal", (L, "O(log^2 n)"), L, "def to_binary(n):\n    bits = ''\n    while n > 0:\n        bits = str(n % 2) + bits\n        n = n // 2\n    return bits\nprint(to_binary(10))")
add("doubling loop", L, N1, "def count(n):\n    i = 1\n    c = 0\n    while i < n:\n        i *= 2\n        c += 1\n    return c")
add("nested halving", NL, N1, "def f(n):\n    total = 0\n    for i in range(n):\n        j = n\n        while j > 1:\n            j //= 2\n            total += 1\n    return total")
add("tribonacci recursion", "O(3^n)", N, "def t(n):\n    if n < 3:\n        return 1\n    return t(n - 1) + t(n - 2) + t(n - 3)\nprint(t(6))")
add("sum recursion slices", N2, N2, "def total(xs):\n    if not xs:\n        return 0\n    return xs[0] + total(xs[1:])\nprint(total([1, 2, 3]))")
add("palindrome slice", N, N, "word = 'level'\nprint(word == word[::-1])")
add("vowel count", N, N1, "def vowels(text):\n    return sum(1 for ch in text if ch in 'aeiou')\nprint(vowels('hello world'))")
add("remove duplicates sorted list", N, N1, "def dedupe(head):\n    cur = head\n    while cur and cur.next:\n        if cur.val == cur.next.val:\n            cur.next = cur.next.next\n        else:\n            cur = cur.next\n    return head")
add("merge k lists heap", ("O(n log n)", "O(n log m)", "O(n log k)", "O(n * m log n)"), (N, "O(k)"), "import heapq\ndef mergeKLists(lists):\n    heap = []\n    for i, node in enumerate(lists):\n        if node:\n            heapq.heappush(heap, (node.val, i, node))\n    out = []\n    while heap:\n        val, i, node = heapq.heappop(heap)\n        out.append(val)\n        if node.next:\n            heapq.heappush(heap, (node.next.val, i, node.next))\n    return out")
add("bfs graph class", "O(V + E)", "O(V)", "from collections import defaultdict, deque\nclass Graph:\n    def __init__(self):\n        self.graph = defaultdict(list)\n    def add_edge(self, u, v):\n        self.graph[u].append(v)\n    def bfs(self, s):\n        visited = {s}\n        queue = deque([s])\n        while queue:\n            u = queue.popleft()\n            print(u, end=' ')\n            for v in self.graph[u]:\n                if v not in visited:\n                    visited.add(v)\n                    queue.append(v)")
add("tree sum iterative", N, N, "def tree_sum(root):\n    if not root:\n        return 0\n    stack = [root]\n    total = 0\n    while stack:\n        node = stack.pop()\n        total += node.val\n        if node.left:\n            stack.append(node.left)\n        if node.right:\n            stack.append(node.right)\n    return total")
add("symmetric tree", N, "O(h)", "def mirror(a, b):\n    if not a and not b:\n        return True\n    if not a or not b or a.val != b.val:\n        return False\n    return mirror(a.left, b.right) and mirror(a.right, b.left)")
add("count sort words", NL, N, "text = 'b a c a'\nwords = text.split()\nwords.sort()\nprint(words)")
add("unique paths dp", "O(n * m)", "O(n * m)", "def paths(m, n):\n    grid = [[1] * n for _ in range(m)]\n    for i in range(1, m):\n        for j in range(1, n):\n            grid[i][j] = grid[i - 1][j] + grid[i][j - 1]\n    return grid[-1][-1]\nprint(paths(3, 4))")
add("unique paths plain recursion", ("O(2^n)", "O(2^n * 2^m)", "O(2^(n + m))"), ("O(n + m)", N), "def paths(r, c):\n    if r == 1 or c == 1:\n        return 1\n    return paths(r - 1, c) + paths(r, c - 1)\nprint(paths(3, 4))")
add("letter combinations", ("O(4^n)", "O(2^n)", "O(n * 2^n)", "O(n * 4^n)", "O(3^n)", "O(n * 3^n)"), ("O(4^n)", "O(2^n)", "O(n * 2^n)", "O(n * 4^n)", "O(3^n)", "O(n * 3^n)"), "keys = {'2': 'abc', '3': 'def'}\ndef letters(digits):\n    out = []\n    def go(i, path):\n        if i == len(digits):\n            out.append(path)\n            return\n        for ch in keys[digits[i]]:\n            go(i + 1, path + ch)\n    go(0, '')\n    return out\nprint(letters('23'))")
add("jump game", N, N1, "def canJump(nums):\n    reach = 0\n    for i, x in enumerate(nums):\n        if i > reach:\n            return False\n        reach = max(reach, i + x)\n    return True")
add("daily temperatures", N, N, "def daily(t):\n    ans = [0] * len(t)\n    st = []\n    for i, x in enumerate(t):\n        while st and t[st[-1]] < x:\n            j = st.pop()\n            ans[j] = i - j\n        st.append(i)\n    return ans")
add("shell sort", (N2, "O(n^2 log n)"), N1, "def shell(a):\n    gap = len(a) // 2\n    while gap > 0:\n        for i in range(gap, len(a)):\n            x = a[i]\n            j = i\n            while j >= gap and a[j - gap] > x:\n                a[j] = a[j - gap]\n                j -= gap\n            a[j] = x\n        gap //= 2\n    return a")
add("list comprehension squares", N, N, "nums = [1, 2, 3, 4]\nsquares = [n * n for n in nums if n % 2]\nprint(squares)")
add("simple class loop", N, N, "class Basket:\n    def __init__(self):\n        self.items = []\n    def add(self, item):\n        self.items.append(item)\n    def total(self):\n        t = 0\n        for price in self.items:\n            t += price\n        return t")


# Data the main program builds itself, which it once took for a fixed size.

add("copy twice as long", "O(n)", "O(n)", """
a=[i for i in range(1,10)]

b=[]

for i in range(2*len(a)):
    b.append(i)
    
print(a is b)
""")
add("built: list(range)", "O(n)", "O(n)", """
a = list(range(10))
for x in a:
    print(x)
""")
add("built: repeat", "O(n)", "O(n)", """
a = [0] * 10
for i in range(len(a)):
    a[i] = i
""")
add("built: random", "O(n log n)", "O(n)", """
import random
a = [random.randint(1, 9) for _ in range(20)]
a.sort()
print(a)
""")
add("built: nested pairs", "O(n^2)", "O(n)", """
a = [i for i in range(10)]
c = 0
for x in a:
    for y in a:
        c += x * y
print(c)
""")
add("built: into function", "O(n)", "O(n)", """
def total(nums):
    s = 0
    for n in nums:
        s += n
    return s
print(total([i * 2 for i in range(8)]))
""")
add("built: dict comp", "O(n)", "O(n)", """
d = {i: i * i for i in range(10)}
for k in d:
    print(k, d[k])
""")
add("built: set", "O(n)", "O(n)", """
s = set(range(10))
t = []
for x in s:
    t.append(x)
""")
add("built: copy", "O(n)", "O(n)", """
a = [i for i in range(10)]
b = a[:]
print(sum(b))
""")
add("built: two lists", "O(n * m)", "O(n + m)", """
a = [i for i in range(10)]
b = [i for i in range(5)]
for x in a:
    for y in b:
        print(x, y)
""")
add("built: grown by loop", "O(n)", "O(n)", """
a = []
for i in range(10):
    a.append(i)
for x in a:
    print(x)
""")
add("built: literal", "O(n)", "O(n)", """
a = [3, 1, 2]
b = []
for x in a:
    b.append(x)
""")
add("built: named n", "O(n)", "O(n)", """
n = 10
a = [i for i in range(n)]
for x in a:
    print(x)
""")
add("built: plain loop", "O(1)", "O(1)", """
for i in range(10):
    print(i)
""")
add("built: grid", "O(n * m)", "O(n * m)", """
g = [[0] * 4 for _ in range(4)]
for row in g:
    for x in row:
        print(x)
""")
add("built: inside fn const", "O(1)", "O(1)", """
def f():
    a = [0] * 26
    for i in range(26):
        a[i] = i
    return a
f()
""")
add("built: count letters", "O(n)", "O(1)", """
def count(s):
    c = [0] * 26
    for ch in s:
        c[ord(ch) - 97] += 1
    return c
print(count("hello"))
""")
add("built: string", "O(n)", "O(n)", """
s = "ab" * 5
for ch in s:
    print(ch)
""")
add("built: tuple gen", "O(n)", "O(n)", """
t = tuple(i for i in range(10))
print(max(t))
""")
add("built: append while", "O(n)", "O(n)", """
a = [i for i in range(6)]
b = []
while len(b) < 2 * len(a):
    b.append(0)
""")
add("built: squares even", "O(n)", "O(n)", """
nums = list(range(1, 21))
evens = [n for n in nums if n % 2 == 0]
print(sum(evens))
""")
add("built: reverse copy", "O(n)", "O(n)", """
x = [i * i for i in range(12)]
y = []
for i in range(len(x) - 1, -1, -1):
    y.append(x[i])
print(y)
""")
add("built: half loop", "O(n)", "O(n)", """
a = [0] * 100
for i in range(len(a) // 2):
    a[i] = 1
""")
add("built: bubble on comp", "O(n^2)", "O(n)", """
arr = [9 - i for i in range(9)]
for i in range(len(arr)):
    for j in range(len(arr) - 1):
        if arr[j] > arr[j + 1]:
            arr[j], arr[j + 1] = arr[j + 1], arr[j]
print(arr)
""")
add("built: halving", "O(n)", "O(n)", """
a = [i for i in range(64)]
n = len(a)
while n > 1:
    n //= 2
print(n)
""")
add("built: matrix sum", "O(n * m)", "O(n * m)", """
m = [[i * j for j in range(5)] for i in range(5)]
t = 0
for i in range(len(m)):
    for j in range(len(m[0])):
        t += m[i][j]
print(t)
""")
add("built: dict count", "O(n)", "O(n)", """
words = ["a", "b"] * 6
count = {}
for w in words:
    count[w] = count.get(w, 0) + 1
print(count)
""")
add("built: sorted built", "O(n log n)", "O(n)", """
data = [7 * i % 11 for i in range(11)]
print(sorted(data)[:3])
""")
add("built: search fn", "O(n)", "O(n)", """
def find(items, x):
    for i in range(len(items)):
        if items[i] == x:
            return i
    return -1
print(find(list(range(50)), 30))
""")
add("built: in list loop", "O(n * m)", "O(n + m)", """
a = [i for i in range(9)]
b = [i for i in range(9)]
c = [x for x in a if x in b]
print(c)
""")
add("built: zip two", "O(n)", "O(n)", """
a = [1] * 5
b = [2] * 5
for x, y in zip(a, b):
    print(x + y)
""")
add("built: join text", "O(n)", "O(n)", """
s = "".join(chr(97 + i) for i in range(20))
print(s[::-1])
""")
add("built: main fn", "O(n)", "O(n)", """
def main():
    a = [i for i in range(10)]
    b = []
    for i in range(2 * len(a)):
        b.append(i)
    print(a is b)
main()
""")
add("built: main literal", "O(n)", "O(1)", """
def main():
    a = [4, 2, 7]
    t = 0
    for x in a:
        t += x
    print(t)
main()
""")
add("built: no data", "O(1)", "O(1)", """
x = 5
y = x * 2
print(x + y)
""")
add("built: max once", "O(n)", "O(n)", """
a = [3] * 7
print(a[0])
""")
add("built: sum of range", "O(1)", "O(1)", """
print(sum(range(10)))
""")
add("built: if name main", "O(n)", "O(n)", """
if __name__ == "__main__":
    a = [i for i in range(10)]
    for x in a:
        print(x)
""")
add("built: walrus free", "O(n)", "O(n)", """
stack = []
for ch in "(())":
    if ch == "(":
        stack.append(ch)
    else:
        stack.pop()
print(not stack)
""")
add("built: class use", "O(n)", "O(n)", """
class Bag:
    def __init__(self, items):
        self.items = items
    def total(self):
        t = 0
        for i in self.items:
            t += i
        return t
print(Bag([i for i in range(10)]).total())
""")
add("built: pairs", "O(n * m)", "O(n * m)", """
x = [i for i in range(6)]
y = [i for i in range(4)]
pairs = []
for a in x:
    for b in y:
        pairs.append((a, b))
print(pairs)
""")
add("built: filter then sort", "O(n log n)", "O(n)", """
def main():
    nums = [i % 7 for i in range(30)]
    small = [n for n in nums if n < 4]
    small.sort()
    print(small)

if __name__ == "__main__":
    main()
""")
add("built: triangle", "O(n^2)", "O(1)", """
rows = 5
for i in range(rows):
    for j in range(i + 1):
        print("*", end="")
    print()
""")
add("built: two pointer", "O(n)", "O(n)", """
a = list(range(20))
i, j = 0, len(a) - 1
while i < j:
    a[i], a[j] = a[j], a[i]
    i += 1
    j -= 1
""")
add("built: set lookup", "O(n)", "O(n)", """
a = [i for i in range(10)]
s = set(a)
hits = 0
for x in a:
    if x in s:
        hits += 1
print(hits)
""")
add("built: letters", "O(n)", "O(1)", """
text = input()
seen = [0] * 26
for ch in text:
    seen[ord(ch) - 97] += 1
print(max(seen))
""")
add("built: deque", "O(n)", "O(n)", """
from collections import deque
q = deque(range(10))
while q:
    print(q.popleft())
""")
add("built: nested copy", "O(n^2)", "O(n)", """
a = [0] * 8
for i in range(len(a)):
    b = a[:]
print(b)
""")
add("built: prime list", "O(n^2)", "O(n)", """
primes = []
for n in range(2, 50):
    if all(n % p for p in primes):
        primes.append(n)
print(primes)
""")
add("built: identity", "O(1)", "O(1)", """
a = [1, 2, 3]
b = a
print(a is b)
""")
