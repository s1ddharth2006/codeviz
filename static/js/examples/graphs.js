export default {
  group: "Graphs",
  programs: [
    {
      id: "graph-bfs",
      title: "Graph traversal: BFS",
      about: "Breadth-first: visits the nearest nodes first, using a queue.",
      time: "O(V + E)",
      space: "O(V)",
      open: "for nb in graph[node]:",
      expected: "A B C D E F",
      code: `from collections import deque

graph = {
    "A": ["B", "C"],
    "B": ["A", "D", "E"],
    "C": ["A", "F"],
    "D": ["B"],
    "E": ["B", "F"],
    "F": ["C", "E"],
}


def bfs(start):
    order = []
    visited = {start}
    queue = deque([start])
    while queue:
        node = queue.popleft()
        order.append(node)
        for nb in graph[node]:
            if nb not in visited:
                visited.add(nb)
                queue.append(nb)
    return order


print(*bfs("A"))
`,
      why: {
        bfs: {
          "order = []": () => "order will hold the nodes in the order they're visited.",
          "visited = {start}": (at) => `Mark ${at.name(at.raw("start"))} as seen, so it can't be added to the queue again.`,
          "queue = deque([start])": (at) => `Put ${at.name(at.raw("start"))} in the queue, which holds the nodes waiting for a visit.`,
          "while queue:": (at) => {
            const n = at.items("queue").length;
            if (!at.went()) return "No nodes are waiting, so everything that can be reached has been visited.";
            return n === 1 ? "One node is waiting in the queue, so keep going." : `${n} nodes are waiting in the queue, so keep going.`;
          },
          "node = queue.popleft()": (at) => at.sure(at.type("queue") === "deque") && `Take ${at.name(at.items("queue")[0])} from the front of the queue, as it has waited the longest.`,
          "order.append(node)": (at) => `Visit ${at.name(at.raw("node"))}. It's number ${at.items("order").length + 1} in the order.`,
          "for nb in graph[node]:": (at) => {
            const node = at.name(at.raw("node"));
            const turn = at.turn();
            if (turn !== "end") return `Look at ${turn === "start" ? "the first" : "the next"} neighbour of ${node}: ${at.name(at.raw("nb", true))}.`;
            return at.line.starting() ? `${node} has no neighbours.` : `That's all of ${node}'s neighbours.`;
          },
          "if nb not in visited:": (at) => `${at.name(at.raw("nb"))} ${at.went() ? "hasn't been seen before, so it needs a visit." : "has been seen already, so there's no need to add it again."}`,
          "visited.add(nb)": (at) => `Mark ${at.name(at.raw("nb"))} as seen straight away, so no other node can add it too.`,
          "queue.append(nb)": (at) => {
            const ahead = at.items("queue").length;
            return `${at.name(at.raw("nb"))} joins the back of the queue, ${ahead ? `behind ${ahead} other${ahead === 1 ? "" : "s"}` : "with nothing ahead of it"}.`;
          },
          "return order": () => "Every node that can be reached has been visited, so return the order.",
        },
      },
    },
    {
      id: "graph-dfs",
      title: "Graph traversal: DFS",
      about: "Depth-first: follows one path as far as it goes, then backs up.",
      time: "O(V + E)",
      space: "O(V)",
      open: "for nb in graph[node]:",
      expected: "A B D E F C",
      code: `graph = {
    "A": ["B", "C"],
    "B": ["A", "D", "E"],
    "C": ["A", "F"],
    "D": ["B"],
    "E": ["B", "F"],
    "F": ["C", "E"],
}


def dfs(node, visited, order):
    visited.add(node)
    order.append(node)
    for nb in graph[node]:
        if nb not in visited:
            dfs(nb, visited, order)
    return order


print(*dfs("A", set(), []))
`,
    },
    {
      id: "graph-dfs-stack",
      title: "Graph traversal: DFS with a stack",
      about: "Depth-first without recursion: a stack holds what's left to try.",
      time: "O(V + E)",
      space: "O(V + E)",
      open: "visited.add(node)",
      expected: "A B D E F C",
      code: `graph = {
    "A": ["B", "C"],
    "B": ["A", "D", "E"],
    "C": ["A", "F"],
    "D": ["B"],
    "E": ["B", "F"],
    "F": ["C", "E"],
}


def dfs(start):
    order = []
    visited = set()
    stack = [start]
    while stack:
        node = stack.pop()
        if node in visited:
            continue
        visited.add(node)
        order.append(node)
        for nb in reversed(graph[node]):
            if nb not in visited:
                stack.append(nb)
    return order


print(*dfs("A"))
`,
    },
    {
      id: "topological-sort",
      title: "Topological sort",
      about: "Orders tasks so each comes after everything it needs.",
      time: "O(V + E)",
      space: "O(V)",
      open: "done.append(node)",
      openTime: 3,
      expected: "wake > shower > coffee > dress > eat > leave",
      code: `from collections import deque

# Each task leads to the ones that have to wait for it
graph = {
    "wake": ["shower", "coffee"],
    "shower": ["dress"],
    "coffee": ["eat"],
    "dress": ["leave"],
    "eat": ["leave"],
    "leave": [],
}


def topological_sort(graph):
    waiting_for = {node: 0 for node in graph}
    for node in graph:
        for nb in graph[node]:
            waiting_for[nb] += 1

    ready = deque(node for node in graph if waiting_for[node] == 0)
    done = []
    while ready:
        node = ready.popleft()
        done.append(node)
        for nb in graph[node]:
            waiting_for[nb] -= 1
            if waiting_for[nb] == 0:
                ready.append(nb)

    if len(done) < len(graph):
        raise ValueError("Some tasks need each other, so no order works")
    return done


print(" > ".join(topological_sort(graph)))
`,
    },
    {
      id: "graph-cycle",
      title: "Detect a loop in a graph",
      about: "A node met again while still on the current path means a loop.",
      time: "O(V + E)",
      space: "O(V)",
      open: "path.add(node)",
      openTime: 3,
      expected: "True",
      code: `graph = {
    "A": ["B", "C"],
    "B": ["D"],
    "C": ["D"],
    "D": ["E"],
    "E": ["B"],
}


def has_cycle():
    path = set()
    done = set()

    def visit(node):
        if node in path:
            return True
        if node in done:
            return False
        path.add(node)
        for nb in graph[node]:
            if visit(nb):
                return True
        path.remove(node)
        done.add(node)
        return False

    for node in graph:
        if visit(node):
            return True
    return False


print(has_cycle())
`,
    },
    {
      id: "islands",
      title: "Count islands in a grid",
      about: "Sinks each island it finds, so it's only counted once.",
      time: "O(rows * cols)",
      space: "O(rows * cols), for the calls on the stack",
      open: "grid[r][c] = 0",
      openTime: 2,
      expected: "Islands: 2",
      code: `def count_islands(grid):
    rows = len(grid)
    cols = len(grid[0])

    def sink(r, c):
        if not (0 <= r < rows and 0 <= c < cols) or grid[r][c] == 0:
            return
        grid[r][c] = 0
        sink(r + 1, c)
        sink(r - 1, c)
        sink(r, c + 1)
        sink(r, c - 1)

    count = 0
    for r in range(rows):
        for c in range(cols):
            if grid[r][c] == 1:
                count += 1
                sink(r, c)
    return count


print("Islands:", count_islands([[1, 1, 0, 0], [1, 0, 0, 1], [0, 0, 1, 1]]))
`,
    },
    {
      id: "union-find",
      title: "Union-find",
      about: "Items in one group lead to the same root. Finding it shortens the way.",
      time: "Close to O(1) for each find or union",
      space: "O(n)",
      open: "parent[find(a)] = find(b)",
      openTime: 3,
      expected: "True False",
      code: `parent = {}


def find(x):
    while parent[x] != x:
        parent[x] = parent[parent[x]]
        x = parent[x]
    return x


def union(a, b):
    parent[find(a)] = find(b)


for x in "ABCDEF":
    parent[x] = x
for a, b in [("A", "B"), ("C", "D"), ("B", "D"), ("E", "F")]:
    union(a, b)
print(find("A") == find("C"), find("A") == find("E"))
`,
    },
    {
      id: "kruskal",
      title: "Minimum spanning tree: Kruskal",
      about: "Adds the cheapest link that doesn't make a loop.",
      time: "O(E log E)",
      space: "O(V + E)",
      open: "tree[a].append((b, weight))",
      openTime: 3,
      expected: "Total: 12",
      code: `def kruskal(nodes, edges):
    parent = {node: node for node in nodes}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    tree = {node: [] for node in nodes}
    total = 0
    for weight, a, b in sorted(edges):
        root_a = find(a)
        root_b = find(b)
        if root_a != root_b:
            parent[root_a] = root_b
            tree[a].append((b, weight))
            tree[b].append((a, weight))
            total += weight
    return total


edges = [(4, "A", "B"), (1, "A", "C"), (2, "B", "C"), (3, "B", "D"), (5, "C", "D"), (6, "D", "E")]
print("Total:", kruskal("ABCDE", edges))
`,
    },
    {
      id: "prim",
      title: "Minimum spanning tree: Prim",
      about: "Grows one tree by always taking its cheapest way out.",
      time: "O((V + E) log V)",
      space: "O(V + E)",
      open: "visited.add(node)",
      openTime: 4,
      expected: "AC CB BD DE costs 12",
      code: `import heapq

graph = {
    "A": {"B": 4, "C": 1},
    "B": {"A": 4, "C": 2, "D": 3},
    "C": {"A": 1, "B": 2, "D": 5},
    "D": {"B": 3, "C": 5, "E": 6},
    "E": {"D": 6},
}


def prim(start):
    visited = set()
    links = []
    total = 0
    heap = [(0, start, start)]
    while heap:
        weight, node, source = heapq.heappop(heap)
        if node in visited:
            continue
        visited.add(node)
        if node != source:
            links.append(source + node)
            total += weight
        for nb, cost in graph[node].items():
            if nb not in visited:
                heapq.heappush(heap, (cost, nb, node))
    return links, total


links, total = prim("A")
print(*links, "costs", total)
`,
    },
  ],
};
