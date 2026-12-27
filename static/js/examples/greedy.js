export default {
  group: "Greedy",
  programs: [
    {
      id: "activity-selection",
      title: "Most meetings in one room",
      about: "Always picks the meeting that ends first.",
      time: "O(n log n)",
      space: "O(n)",
      open: "if start >= free_from:",
      openTime: 3,
      expected: "[(1, 4), (5, 7), (8, 11)]",
      code: `def most_meetings(meetings):
    chosen = []
    free_from = 0
    for start, end in sorted(meetings, key=lambda m: m[1]):
        if start >= free_from:
            chosen.append((start, end))
            free_from = end
    return chosen


print(most_meetings([(1, 4), (3, 5), (0, 6), (5, 7), (3, 9), (8, 11)]))
`,
    },
  ],
};
