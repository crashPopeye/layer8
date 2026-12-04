import { Archive, FileText, FolderTree, GitCompare, GitPullRequest, Hand, Palette, Puzzle, Workflow } from "lucide-react";
import { registerPanel } from "@/dock/registry";
import { ArchivedPanel } from "./archived";
import { ArtifactList } from "./artifacts";
import { ChangesList } from "./changes";
import { FilesPanel } from "./files";
import { PluginsPanel } from "./plugins";
import { PRPanel } from "./pr";
import { PRBadge } from "./pr/badge";
import { registerBadge } from "./tasks/badges";
import { ThemePanel } from "./theme";
import { Welcome } from "./welcome";
import { WorkflowsPanel } from "./workflows";

registerPanel({ id: "artifacts", title: "Artifacts", icon: FileText, component: ArtifactList, defaultPosition: "right" });
registerPanel({ id: "changes", title: "Changes", icon: GitCompare, component: ChangesList, defaultPosition: "right" });
registerPanel({ id: "pr", title: "PR", icon: GitPullRequest, component: PRPanel, defaultPosition: "right" });
registerPanel({ id: "files", title: "Files", icon: FolderTree, component: FilesPanel, defaultPosition: "right" });
registerPanel({ id: "theme", title: "Theme", icon: Palette, component: ThemePanel, defaultPosition: "right" });
registerPanel({ id: "plugins", title: "Plugins", icon: Puzzle, component: PluginsPanel, defaultPosition: "right" });
registerPanel({ id: "workflows", title: "Workflows", icon: Workflow, component: WorkflowsPanel, defaultPosition: "center" });
registerPanel({ id: "archived", title: "Archived", icon: Archive, component: ArchivedPanel, defaultPosition: "center" });
registerPanel({ id: "welcome", title: "Welcome", icon: Hand, component: Welcome, defaultPosition: "center", areas: ["center"] });

registerBadge({ id: "pr", title: "Pull request", on: "task", component: PRBadge });
