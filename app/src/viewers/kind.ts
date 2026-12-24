/** How a file is shown. */
export type ViewerKind = "markdown" | "html" | "image" | "code" | "binary";

const textTypes = /^text\/|[/+](json|xml|javascript|yaml|toml|x-sh)\b/;

/** Picks the viewer for a file from its name and the media type the daemon served it with. */
export function viewerFor(name: string, type: string): ViewerKind {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (ext === "md" || ext === "markdown" || type.startsWith("text/markdown")) return "markdown";
  if (ext === "html" || ext === "htm" || type.startsWith("text/html")) return "html";
  if (type.startsWith("image/")) return "image";
  if (textTypes.test(type)) return "code";
  return "binary";
}

const languageByName = new Map([
  ["makefile", "make"],
  ["dockerfile", "docker"],
  ["go.mod", "go"],
  ["cmakelists.txt", "cmake"],
  ["gemfile", "ruby"],
  ["rakefile", "ruby"],
  ["jenkinsfile", "groovy"],
  ["justfile", "just"],
]);

const languageByPrefix: [string, string][] = [
  [".env.", "dotenv"],
  ["dockerfile.", "docker"],
];

const languageByExtension = new Map([
  ["h", "c"],
  ["hpp", "cpp"],
  ["cc", "cpp"],
  ["hh", "cpp"],
  ["cxx", "cpp"],
  ["m", "objective-c"],
  ["htm", "html"],
  ["svg", "xml"],
  ["plist", "xml"],
  ["ex", "elixir"],
  ["exs", "elixir"],
  ["ml", "ocaml"],
  ["pl", "perl"],
  ["mk", "make"],
  ["patch", "diff"],
  ["conf", "ini"],
  ["env", "dotenv"],
]);

/** Returns the highlighting language for a file name: a well-known file name, or its extension. */
export function languageOf(name: string): string {
  const base = name.split("/").pop()!.toLowerCase();
  const known = languageByName.get(base) ?? languageByPrefix.find(([prefix]) => base.startsWith(prefix))?.[1];
  if (known) return known;
  if (!base.includes(".")) return "text";
  const ext = base.split(".").pop()!;
  return languageByExtension.get(ext) ?? ext;
}
