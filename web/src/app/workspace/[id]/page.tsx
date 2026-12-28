import WorkspaceClient from "./WorkspaceClient";

export function generateStaticParams() {
  return [{ id: "workspace" }];
}

export default function WorkspacePage() {
  return <WorkspaceClient />;
}
