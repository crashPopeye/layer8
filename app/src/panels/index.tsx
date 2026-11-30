import { Palette, Puzzle } from "lucide-react";
import { registerPanel } from "@/dock/registry";
import { PluginsPanel } from "./plugins";
import { ThemePanel } from "./theme";

registerPanel({ id: "theme", title: "Theme", icon: Palette, component: ThemePanel, defaultPosition: "center" });
registerPanel({ id: "plugins", title: "Plugins", icon: Puzzle, component: PluginsPanel, defaultPosition: "center" });
