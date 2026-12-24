import "server-only";
import { projectsModeOf, type ProjectsMode } from "./projects";

/** The PROJECTS runtime switch (`fly secrets set PROJECTS=invite` or `=on`, which restarts the app; no rebuild). */
export function projectsMode(): ProjectsMode {
  return projectsModeOf(process.env.PROJECTS);
}
