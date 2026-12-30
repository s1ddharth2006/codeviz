# Code Visualiser

Paste your own Python, watch it run line by line, and see exactly where it goes wrong.

**[Try it in your browser](https://s1ddharth2006.github.io/codeviz/)**. There's nothing to install.

![Someone predicts what binary search prints and gets it wrong. It runs step by step, then shows where the 8 came from. A second wrong answer is put down to thinking that a list was copied. Then a linked list is reversed, merge sort races bubble sort, and a chart shows how bubble sort grows](docs/demo.gif)

- Step forwards and backwards, play, or drag along the timeline, which shows every call as a clip
- Read what each line does in plain words, with its real values: "Is nums[5] equal to 56? It's 23, so no."
- **Predict** what a program prints, then watch it run beside your answer. It stops where you went wrong and says why
- **Race** two algorithms on the same numbers, a line of each at a time
- **Measure how it grows**: run your code on bigger and bigger inputs and see which curve it follows
- Jump to the step that printed the first wrong character, or to the next time a line runs
- See variables, the call stack and printed output at every step
- Watch lists with their index pointers, grids, dictionaries, linked lists, trees, graphs and heaps
- Errors are explained in plain words beside the line that caused them
- Write code with VS Code-style colours, indentation and autocomplete, and a cursor that glides
- Pick from twelve themes, including LeetCode and GitHub Dark
- Arrange the panels in four layouts, and drag their edges to resize them
- Open 69 ready-made programs, from binary search to N queens, each with its time and space
- See a guess at the time and space of your own code, with the reasons
- Answer `input()` as the program asks, and import packages such as NumPy and pandas
- Check the output against what you expected, and share code by link

## Run it locally

You need Python 3.12 or newer and an internet connection. The editor, the animation library and the
in-browser Python all come from a CDN.

```powershell
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env
python manage.py migrate
python manage.py runserver
```

On macOS or Linux, use `source .venv/bin/activate` and `cp`. Then open http://localhost:8000.

## Programs

**Algorithms**, in the navbar, opens a panel with a search and a list of topics. The first topic is **Custom code**,
which is the place for your own. It's kept in your browser.
If you change a ready-made program, your version is kept there too, apart from your own code.

| Group | Programs |
|---|---|
| Arrays and strings | Two pointers, sliding window, prefix sums, maximum subarray, palindrome, anagram, two sum |
| Searching and sorting | Linear and binary search; bubble, insertion, selection, merge, quick, heap and counting sort |
| Stacks and queues | Balanced brackets, next greater number, queue from two stacks |
| Linked lists | Traverse, insert, remove, reverse, reverse part, find the middle, detect a loop, merge |
| Doubly linked lists | Traverse, insert, delete, reverse, LRU cache |
| Trees and heaps | Four traversals, height, binary search tree search, insert and delete, trie, heap |
| Graphs | BFS, DFS, DFS with a stack, topological sort, detect a loop, islands, union-find, Kruskal, Prim |
| Shortest paths | Fewest links (BFS), Dijkstra, Bellman-Ford, Floyd-Warshall, A* on a grid |
| Recursion and backtracking | Factorial, Tower of Hanoi, subsets, permutations, N queens |
| Dynamic programming | Fibonacci, fewest coins, knapsack, longest common and longest increasing subsequence |
| Greedy, number problems | Most meetings in one room, greatest common divisor, prime sieve |

To add one, add an entry to a file in `static/js/examples/`. The tests run every entry, check its output, and
check that its stated time and space agree with the app's own guess.

## Time and space

The strip under the code shows both. For a ready-made program it's the textbook answer. For your own code it's
a guess, worked out when you press Run. Select it to see why, line by line, and the figures for each function.

`complexity.py` reads the code without running it. It works out how often loops go round, how recursion splits
the problem, what built-in functions cost, and what grows in memory. Time is for the worst case. Space counts
everything the code makes, its result included, but not its input.

In the main program, data of a fixed length stands for data of any length, whether it's typed out (`[3, 1, 2]`) or
built (`[0] * 10`, `[i for i in range(10)]`). A bare loop over ten or fewer fixed values counts as constant.

**It's a guess, and it can be wrong.** On 30 programs it had never seen, its first try got 26 of the times and
25 of the spaces right. Those programs now pass and are in the tests, with 132 others. Expect trouble with
unusual loops, several functions that call each other, and code that relies on a clever mathematical argument.

## Growth

The Growth view runs the program on bigger and bigger inputs, counts the lines it runs each time and finds the
curve that fits. Then it compares that with the guess, which only reads the code.

`grow.py` finds a list, some text, a graph, a grid or a number written in the main part of the program, and
swaps in longer ones of the same kind: in order if yours was, with repeats if yours had them, a palindrome if
yours was one. Of the 69 ready-made programs, 53 have something it can grow. The measurement matches the guess
for 40 of them, is lower for 9, and has no clear pattern for 4. It's never higher.

Lower is often right: a guess is for the worst case, and a line that calls `sorted()` counts as one line however
much work it hides. Code that only defines functions has nothing to grow until you add a line that calls one.

## Race

Both programs get the same numbers and run a line at a time. Your own code can race too, if it has a list of
numbers in it. Recording stops at 2,000 steps, so a slow program with a lot of numbers may be "still going".

## Keys

| Key | Does |
|---|---|
| `Ctrl+Enter` | Run |
| `Ctrl+Space` | Show suggestions. They also appear as you type. |
| `Enter` or `Tab` | Accept the selected suggestion |
| `Space` | Play or pause |
| `Left`, `Right` | Step back, step forward |
| `Home`, `End` | First step, last step |
| `/` | Choose an algorithm |
| `N`, or select a line number | The next time that line runs |
| Arrow keys, on an edge between panels | Resize them. `Home` and `End` go as far as it can. |
| `Escape`, then `Tab` | Leave the editor (`Tab` alone indents) |

## Tests

```powershell
pip install -r requirements-dev.txt
python manage.py test
node --test tests/js/logic.test.mjs tests/js/pictures.test.mjs tests/js/typing.test.mjs tests/js/cost.test.mjs tests/js/link.test.mjs tests/js/themes.test.mjs tests/js/racing.test.mjs tests/js/growth.test.mjs tests/js/finder.test.mjs
```

The JavaScript tests run the real tracer, so `python` must be on your PATH (or set `PYTHON`).

## How it works

1. `runner.js` sends the code to a Web Worker.
2. `tracer.py` runs it there under Pyodide, recording a snapshot before each line, at each return and at
   each error.
3. `trace.js` rebuilds the snapshots and measures the whole run.
4. `player.js` holds the current step number.
5. `scene.js` decides what to draw for that step, and `render/` draws it, animating from the step before.

## Design decisions

**Your code never runs on a server.** It runs in the visitor's browser. The worker also has its own
security policy (`visualizer/headers.py`) that only allows Pyodide's files, so code from a shared link
can't call this site or send data anywhere. Shared code waits for you to press Run.

**The same protection without a server.** GitHub Pages can't send security headers, so there the worker
starts inside a sandboxed frame that carries the policy itself (`static/js/boxed.js`). The frame has no
origin, which also keeps the code away from anything saved by other sites at the same `github.io` address.
It's one pixel and not hidden, because browsers give hidden frames low priority and programs ran three
times slower.

**Record first, then play.** The program runs once and every step is saved, which is what makes stepping
backwards and scrubbing possible. The first 2,000 steps are recorded, up to 120 items per collection and
1,500 values per step. A longer program still runs to its end, and you see its last step and full output.
Programs stop after 7 seconds, or after 10 if a single line hangs.

**Input runs the program again.** When `input()` has nothing to read, the program stops and the page asks
you. It then runs from the start with your answer added, using the same random numbers, and playback
carries on from where you were.

**Sleeping is instant.** `time.sleep(5)` moves the program's clocks on by 5 seconds without the wait.

**Snapshots are copies, sent as changes.** Each step copies its values, so later changes can't alter it.
Only objects that differ from the previous step are sent to the page.

**Recording never runs your code.** The tracer reads attributes directly and doesn't call your `__repr__`,
`__eq__` or properties, so watching a program can't change what it does.

**Pointers come from reading the source.** `nums[i]` and `nums[mid + 1]` show that `i` and `mid` point into
`nums`. `left` and `right` are found through the midpoint they produce: `mid = (left + right) // 2`.

**A step looks the same however you reach it.** Layout depends on the step number and never on the route
taken. Linked-list nodes keep their places, so a reversal shows arrows turning and not boxes jumping.

**Captions never guess.** `explain.py` reads the program with Python's `ast` and lists what each statement does, without
running any of it. `captions.js` puts that together with the recorded values. A result always comes from the next step in
the same call, so `if stack.pop() > 3` isn't worked out a second time. If the record doesn't back a caption up, it says
less, and at worst "About to run line 8". Six ready-made programs also say why, in `purpose.js`. That only shows if the
function is unchanged and the values fit: a binary search on an unsorted list goes back to the plain captions.

**A wrong prediction is explained by running it.** `mistakes.py` knows dozens of ways that Python is often misread, such as
thinking that `range(5)` gives 5 too. It changes the program to work that way and runs it. Only if that prints what you
said does it tell you so, and if it fits just the first few lines, it says that too. If nothing fits, `predict.js` goes
back through the recorded steps to the one that put the different value there.

**Autocomplete is Jedi, in its own copy of Python.** [Jedi](https://jedi.readthedocs.io) reads the code
without running it, so it knows your own classes and variables as well as Python's. A separate worker means
suggestions still work while a program is running or stuck. It loads shortly after the page on a computer,
and when you first tap the editor on a phone.

**It's a studio for playing back code.** Values are pads that light up when the code touches them, calls are clips on
a timeline, and the tools are panels floating round an open space where the data is drawn. Only what's happening now
gives off light: the pads, the current line, the playhead, and a glow behind the panels that follows it in the colour
of the function that's running. Words are in Urbanist and code in JetBrains Mono, both upright.

**Every colour has one job.** Cyan is what's happening now, lime is what came out right, red is an error, and
lavender and deeper limes stand for the program's functions, on the timeline and on the call stack. Each function also
has a shape, a circle, triangle, square or star, so colour is never the only clue. The palette is the same in all
twelve themes. The dark ones share one near-black, and the light ones keep their own background, with deeper shades of
the same hues. What each theme brings is its code colours. Tests check that everything is easy to
read, and that the function colours stay apart for colour-blind readers.

**Movement shows what changed.** Values roll when they change, swapped items cross in arcs, and new letters
cool from the accent into their own colour. Nothing moves for decoration, stepping quickly never waits for an
animation, and everything holds still if your system asks for reduced motion.

**The timeline is the shape of the program.** Every call is a clip, as long as it lasted and as high as it was
deep, so a merge sort looks nothing like a loop. It's the timeline when you're watching and the track in a race.

## Putting it online

There are two ways, from the same code.

| | GitHub Pages | With Django |
|---|---|---|
| Needs | Nothing but the repository | A server that runs Python, and a database |
| A shared link | Holds the code itself, so it's longer but never expires | Holds an ID, and the code is in the database |

### GitHub Pages

`python manage.py build_site` makes a `site` folder of plain files that works at any address. You don't need
to run it yourself: `.github/workflows/pages.yml` runs the tests, builds the site and publishes it whenever
`main` changes. If a test fails, the live site stays as it was.

In a copy of this repository, first go to **Settings > Pages** and set **Source** to **GitHub Actions**.

### With Django

Set `DJANGO_SECRET_KEY` and `DJANGO_ALLOWED_HOSTS`, and leave `DJANGO_DEBUG` out. Then:

```sh
python manage.py migrate
python manage.py collectstatic --noinput
gunicorn config.wsgi        # install gunicorn on the server
```

Before you do:

- **Database.** SQLite suits one server with a disk that persists. Otherwise move `DATABASES` to PostgreSQL.
- **Rate limits.** They count per visitor address and per server process. Behind a proxy, make sure
  `REMOTE_ADDR` is the visitor's address, and with several processes use a shared cache (see `CACHES`).

## What it can and can't run

Python 3.14 with the whole language: classes, generators, decorators, `async`, pattern matching and so on.
The tests run 41 varied programs and check that each prints the same as in ordinary Python.

| Works | Doesn't, because it runs in a browser |
|---|---|
| Almost all of the standard library | Threads and starting other programs |
| `input()` and `sys.stdin` | The internet, such as `requests.get()` |
| Packages in [Pyodide's list](https://pyodide.org/en/stable/usage/packages-in-pyodide.html), such as NumPy and pandas | Packages outside that list |
| Reading and writing temporary files | Your own files, or code split over several files |
| | Windows and drawing: `tkinter`, `turtle`, `pygame`, Matplotlib charts |

Anything runs step by step, but only these get a drawing. Other values are shown as text.

| Picture | Drawn for |
|---|---|
| Cells and grids | Lists, tuples, deques, NumPy arrays, and lists of lists |
| Entries | Dictionaries, sets and simple objects |
| Linked list | Objects with a `next`, or one link to their own class. With a `prev` too, both links are drawn. |
| Tree | Objects with `left` and `right`, or holding a list or dictionary of their own class, such as a trie |
| Graph | A dictionary whose neighbours are all keys too, `{"A": ["B"], "B": []}`, with or without weights. A dictionary or list with a name like `graph` or `adj`. Objects with `neighbors`. Up to 60 nodes. |
| Heap | A list used with `heapq`, or named like `heap` or `pq`. Shown under its usual list, up to 31 items. |

In a graph, nodes found in a variable called `visited`, `seen` or similar get a ring. List comprehensions and
generator expressions count as one step.
