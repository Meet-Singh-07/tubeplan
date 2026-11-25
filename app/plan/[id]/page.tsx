import { WorkspaceClient } from "@/components/WorkspaceClient";

export default async function PlanPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <WorkspaceClient planId={id} />;
}
