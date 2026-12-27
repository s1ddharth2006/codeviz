export default {
  group: "Shortest paths",
  programs: [
    {
      id: "path-bfs",
      title: "Fewest links (BFS)",
      about: "When every link costs the same, BFS finds the shortest path.",
      time: "O(V + E)",
      space: "O(V)",
      open: "for nb in graph[node]:",
      expected: "A > C > F",
      code: `from collections import deque

graph = {
    "A": ["B", "C"],
    "B": ["A", "D", "E"],
    "C": ["A", "F"],
    "D": ["B"],
    "E": ["B", "F"],
    "F": ["C", "E"],
}


def shortest_path(start, goal):
    came_from = {start: None}
    queue = deque([start])
    while queue:
        node = queue.popleft()
        if node == goal:
            break
        for nb in graph[node]:
            if nb not in came_from:
                came_from[nb] = node
                queue.append(nb)

    path = []
    node = goal
    while node:
        path.append(node)
        node = came_from[node]
    return path[::-1]


print(" > ".join(shortest_path("A", "F")))
`,
    },
    {
      id: "dijkstra",
      title: "Dijkstra's algorithm",
      about: "Always settles the closest node next. Weights can't be negative.",
      time: "O((V + E) log V)",
      space: "O(V + E)",
      open: "if node in visited:",
      openTime: 3,
      expected: "A > C > B > D > E costs 7",
      code: `import heapq

graph = {
    "A": {"B": 4, "C": 1},
    "B": {"D": 1},
    "C": {"B": 2, "D": 5},
    "D": {"E": 3},
    "E": {},
}


def dijkstra(start, goal):
    best = {start: 0}
    came_from = {}
    visited = set()
    heap = [(0, start)]
    while heap:
        cost, node = heapq.heappop(heap)
        if node in visited:
            continue
        visited.add(node)
        for nb, weight in graph[node].items():
            total = cost + weight
            if total < best.get(nb, float("inf")):
                best[nb] = total
                came_from[nb] = node
                heapq.heappush(heap, (total, nb))

    path = [goal]
    while path[-1] != start:
        path.append(came_from[path[-1]])
    return path[::-1], best[goal]


path, cost = dijkstra("A", "E")
print(" > ".join(path), "costs", cost)
`,
    },
    {
      id: "bellman-ford",
      title: "Bellman-Ford algorithm",
      about: "Tries every link until nothing improves. Allows negative weights.",
      time: "O(V * E)",
      space: "O(V)",
      open: "if dist[node] + weight < dist[nb]:",
      expected: "{'A': 0, 'B': 1, 'C': 3, 'D': 3}",
      code: `graph = {
    "A": {"B": 4, "C": 3},
    "B": {"D": 2},
    "C": {"B": -2, "D": 5},
    "D": {},
}


def bellman_ford(start):
    dist = {node: float("inf") for node in graph}
    dist[start] = 0
    for _ in range(len(graph) - 1):
        changed = False
        for node in graph:
            for nb, weight in graph[node].items():
                if dist[node] + weight < dist[nb]:
                    dist[nb] = dist[node] + weight
                    changed = True
        if not changed:
            break
    return dist


print(bellman_ford("A"))
`,
    },
    {
      id: "floyd-warshall",
      title: "Floyd-Warshall algorithm",
      about: "Asks, for every pair, whether going through node k is shorter.",
      time: "O(V^3)",
      space: "O(1), as it reuses the table it's given",
      open: "if dist[i][k] + dist[k][j] < dist[i][j]:",
      expected: "[0, 3, 5, 6]\n[5, 0, 2, 3]\n[3, 6, 0, 1]\n[2, 5, 7, 0]",
      code: `inf = float("inf")
dist = [
    [0, 3, inf, 7],
    [8, 0, 2, inf],
    [5, inf, 0, 1],
    [2, inf, inf, 0],
]


def floyd_warshall(dist):
    n = len(dist)
    for k in range(n):
        for i in range(n):
            for j in range(n):
                if dist[i][k] + dist[k][j] < dist[i][j]:
                    dist[i][j] = dist[i][k] + dist[k][j]


floyd_warshall(dist)
for row in dist:
    print(row)
`,
    },
    {
      id: "a-star",
      title: "A* search on a grid",
      about: "Like Dijkstra, but tries squares that look nearer the goal first.",
      time: "O(n log n) for n squares",
      space: "O(n)",
      open: "if grid[nr][nc] == \"#\" or (nr, nc) in steps:",
      openTime: 10,
      expected: "S * * #\n# # * *\n. . # *\n. . . G\nSteps: 6",
      code: `import heapq

grid = [
    ["S", ".", ".", "#"],
    ["#", "#", ".", "."],
    [".", ".", "#", "."],
    [".", ".", ".", "G"],
]


def guess(square, goal):
    return abs(square[0] - goal[0]) + abs(square[1] - goal[1])


def a_star(start, goal):
    steps = {start: 0}
    came_from = {}
    heap = [(guess(start, goal), start)]
    while heap:
        _, square = heapq.heappop(heap)
        if square == goal:
            break
        r, c = square
        for nr, nc in [(r, c + 1), (r + 1, c), (r, c - 1), (r - 1, c)]:
            if not (0 <= nr < len(grid) and 0 <= nc < len(grid[0])):
                continue
            if grid[nr][nc] == "#" or (nr, nc) in steps:
                continue
            steps[nr, nc] = steps[square] + 1
            came_from[nr, nc] = square
            heapq.heappush(heap, (steps[nr, nc] + guess((nr, nc), goal), (nr, nc)))

    square = came_from[goal]
    while square != start:
        r, c = square
        grid[r][c] = "*"
        square = came_from[square]
    return steps[goal]


steps = a_star((0, 0), (3, 3))
for row in grid:
    print(*row)
print("Steps:", steps)
`,
    },
  ],
};
