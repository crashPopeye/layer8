const lines = [
  "What are we cooking today?",
  "What shall we break today?",
  "Ready when you are.",
  "Ship it or skip it?",
  "What's on the menu?",
  "Let's build something.",
  "Where do we start?",
  "What needs fixing?",
  "Got an idea?",
  "What's next?",
  "Let's make it work.",
  "Small change or big bet?",
  "What are we shipping?",
  "Point me at a problem.",
  "Which bug is it today?",
  "Fresh start. What's the plan?",
  "Tell me what you need.",
  "Let's get to work.",
  "What should exist that doesn't?",
  "One task at a time.",
];

/** A random greeting for the New task screen. */
export function greeting(random = Math.random): string {
  return lines[Math.floor(random() * lines.length)];
}
