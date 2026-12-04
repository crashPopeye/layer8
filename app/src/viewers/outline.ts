/** A markdown heading: its level, plain text, and 1-based source line. */
export interface Heading {
  level: number;
  text: string;
  line: number;
}

/** Lists the ATX headings of a markdown document, skipping fenced code blocks. */
export function outline(markdown: string): Heading[] {
  const headings: Heading[] = [];
  let fence = "";
  markdown.split("\n").forEach((src, i) => {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(src)?.[1];
    if (fence) {
      if (marker?.[0] === fence[0] && marker.length >= fence.length) fence = "";
      return;
    }
    if (marker) return void (fence = marker);
    const m = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/.exec(src);
    if (m) headings.push({ level: m[1].length, text: plain(m[2]), line: i + 1 });
  });
  return headings;
}

function plain(inline: string): string {
  return inline
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`]/g, "")
    .trim();
}
