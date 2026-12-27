export default {
  group: "Number problems",
  programs: [
    {
      id: "gcd",
      title: "Greatest common divisor (Euclid)",
      about: "Swaps in the remainder until nothing is left over.",
      time: "O(log n)",
      space: "O(1)",
      open: "a, b = b, a % b",
      expected: "12",
      code: `def gcd(a, b):
    while b:
        a, b = b, a % b
    return a


print(gcd(84, 60))
`,
    },
    {
      id: "sieve",
      title: "Prime numbers (sieve)",
      about: "Crosses out the multiples of each prime.",
      time: "O(n log log n)",
      space: "O(n)",
      open: "prime[multiple] = False",
      openTime: 6,
      expected: "[2, 3, 5, 7, 11, 13, 17, 19]",
      code: `def primes_up_to(n):
    prime = [True] * (n + 1)
    prime[0] = prime[1] = False
    for i in range(2, int(n ** 0.5) + 1):
        if prime[i]:
            for multiple in range(i * i, n + 1, i):
                prime[multiple] = False
    return [i for i in range(n + 1) if prime[i]]


print(primes_up_to(20))
`,
    },
  ],
};
