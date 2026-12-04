import { PageSkeleton } from "../../ui";

export default function Loading() {
  return <PageSkeleton variant="list" actions={1} rows={4} />;
}
