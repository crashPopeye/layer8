import { FileText, FolderTree, GitCompare, GitPullRequest, Hand, Palette, Puzzle } from "lucide-react";
import { registerPanel } from "@/dock/registry";
import { ArtifactList } from "./artifacts";
import { ChangesList } from "./changes";
import { FilesPanel } from "./files";
import { PluginsPanel } from "./plugins";
import { PRPanel } from "./pr";
import { ThemePanel } from "./theme";
import { Welcome } from "./welcome";

registerPanel({ id: "artifacts", title: "Artifacts", icon: FileText, component: ArtifactList, defaultPosition: "right" });
registerPanel({ id: "changes", title: "Changes", icon: GitCompare, component: ChangesList, defaultPosition: "right" });
registerPanel({ id: "pr", title: "PR", icon: GitPullRequest, component: PRPanel, defaultPosition: "right" });
registerPanel({ id: "files", title: "Files", icon: FolderTree, component: FilesPanel, defaultPosition: "right" });
registerPanel({ id: "theme", title: "Theme", icon: Palette, component: ThemePanel, defaultPosition: "right" });
registerPanel({ id: "plugins", title: "Plugins", icon: Puzzle, component: PluginsPanel, defaultPosition: "right" });
registerPanel({ id: "welcome", title: "Welcome", icon: Hand, component: Welcome, defaultPosition: "center" });
